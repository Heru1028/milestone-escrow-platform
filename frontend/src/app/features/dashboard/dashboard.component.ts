import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import {
  Contract,
  LedgerAuditReport,
  Milestone,
  ReminderLogItem,
  User,
} from '../../core/models';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent implements OnInit {
  activeTab = signal<'contracts' | 'ledger' | 'reminders'>('contracts');
  paymentMode = signal<'SIMULATOR' | 'STRIPE'>('SIMULATOR');
  contracts = signal<Contract[]>([]);
  freelancers = signal<User[]>([]);
  ledger = signal<LedgerAuditReport | null>(null);
  reminders = signal<ReminderLogItem[]>([]);

  toast = signal<{ type: 'success' | 'error' | 'info'; message: string } | null>(
    null,
  );
  busyId = signal<string | null>(null);
  lastIdempotencyKeys = signal<Record<string, string>>({});

  // Create Contract Modal State
  showCreateContract = signal(false);
  newContract = {
    title: '',
    description: '',
    freelancerId: '',
    platformFeeBps: 1000,
    milestoneTitle: 'Phase 1: Core Delivery',
    milestoneDescription: 'Initial implementation and test suite.',
    milestoneAmountDollars: 1000,
    milestoneDueDate: new Date(Date.now() + 7 * 86400000)
      .toISOString()
      .slice(0, 10),
  };

  // Resolve Dispute Modal State
  resolvingMilestone = signal<Milestone | null>(null);
  resolveForm = {
    resolution: 'SPLIT' as 'REFUND_CLIENT' | 'RELEASE_FREELANCER' | 'SPLIT',
    clientRefundPercent: 50,
    mediatorNote: 'Resolved via 50/50 mediation settlement.',
  };

  readonly user = computed(() => this.auth.user());

  readonly escrowBalanceCents = computed(() => {
    const acc = this.ledger()?.accounts.find((a) => a.code === 'ESCROW_HOLD');
    return acc?.balanceCents ?? 0;
  });

  readonly releasedPayoutsCents = computed(() => {
    const acc = this.ledger()?.accounts.find(
      (a) => a.code === 'FREELANCER_PAYOUT',
    );
    return acc?.balanceCents ?? 0;
  });

  readonly platformFeesCents = computed(() => {
    const acc = this.ledger()?.accounts.find((a) => a.code === 'PLATFORM_FEE');
    return acc?.balanceCents ?? 0;
  });

  readonly activeDisputesCount = computed(() =>
    this.contracts()
      .flatMap((c) => c.milestones)
      .filter((m) => m.status === 'DISPUTED').length,
  );

  constructor(
    readonly auth: AuthService,
    private readonly api: ApiService,
    private readonly router: Router,
  ) {}

  ngOnInit() {
    if (!this.auth.isAuthenticated()) {
      this.router.navigate(['/login']);
      return;
    }
    this.refreshAll();
  }

  refreshAll() {
    this.api.getPaymentMode().subscribe((r) => this.paymentMode.set(r.mode));
    this.api.getContracts().subscribe((c) => this.contracts.set(c));
    this.api.getLedgerAudit().subscribe((l) => this.ledger.set(l));
    this.api.getReminders().subscribe((r) => this.reminders.set(r));
    this.api.getFreelancers().subscribe((f) => {
      this.freelancers.set(f);
      if (!this.newContract.freelancerId && f.length > 0) {
        this.newContract.freelancerId = f[0].id;
      }
    });
  }

  formatUsd(cents: number): string {
    const sign = cents < 0 ? '-' : '';
    return `${sign}$${(Math.abs(cents) / 100).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  statusBadgeClass(status: string): string {
    switch (status) {
      case 'DRAFT':
        return 'bg-slate-800 text-slate-300 border-slate-700';
      case 'FUNDED':
        return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
      case 'SUBMITTED':
        return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30';
      case 'DISPUTED':
        return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
      case 'RELEASED':
        return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
      case 'REFUNDED':
        return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
      default:
        return 'bg-slate-800 text-slate-300 border-slate-700';
    }
  }

  createContract() {
    if (!this.newContract.title.trim() || !this.newContract.freelancerId) {
      this.notify('error', 'Please fill in contract title and freelancer.');
      return;
    }

    this.api
      .createContract({
        title: this.newContract.title,
        description: this.newContract.description || 'Milestone escrow contract',
        freelancerId: this.newContract.freelancerId,
        platformFeeBps: Number(this.newContract.platformFeeBps),
        milestones: [
          {
            title: this.newContract.milestoneTitle,
            description: this.newContract.milestoneDescription,
            amountCents: Math.round(
              Number(this.newContract.milestoneAmountDollars) * 100,
            ),
            dueDate: new Date(this.newContract.milestoneDueDate).toISOString(),
          },
        ],
      })
      .subscribe({
        next: () => {
          this.showCreateContract.set(false);
          this.newContract.title = '';
          this.newContract.description = '';
          this.notify('success', 'Contract and initial milestone created.');
          this.refreshAll();
        },
        error: (err) =>
          this.notify('error', err?.error?.message || 'Failed to create contract'),
      });
  }

  fundMilestone(ms: Milestone, reuseKey = false) {
    const existingKey = this.lastIdempotencyKeys()[ms.id];
    const key =
      reuseKey && existingKey
        ? existingKey
        : `idem_fund_${ms.id.slice(0, 8)}_${Date.now()}`;

    this.busyId.set(ms.id);
    this.api.fundMilestone(ms.id, key).subscribe({
      next: (res) => {
        this.busyId.set(null);
        this.lastIdempotencyKeys.update((map) => ({ ...map, [ms.id]: key }));
        if (res?.idempotencyReplay) {
          this.notify(
            'info',
            `Idempotent replay detected (Key: ${key}) — returned cached result without double-charging!`,
          );
        } else {
          this.notify(
            'success',
            `Milestone funded into escrow (${this.formatUsd(ms.amountCents)}). Key: ${key}`,
          );
        }
        this.refreshAll();
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify('error', err?.error?.message || 'Funding failed');
      },
    });
  }

  submitWork(ms: Milestone) {
    const note = window.prompt(
      'Enter deliverable summary / PR link:',
      'All unit tests passing, PR merged to main.',
    );
    if (!note) return;

    this.busyId.set(ms.id);
    this.api.submitDeliverable(ms.id, note).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notify('success', 'Deliverable submitted for client approval.');
        this.refreshAll();
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify('error', err?.error?.message || 'Submission failed');
      },
    });
  }

  releaseMilestone(ms: Milestone) {
    const key = `idem_rel_${ms.id.slice(0, 8)}_${Date.now()}`;
    this.busyId.set(ms.id);
    this.api.releaseMilestone(ms.id, key).subscribe({
      next: (res) => {
        this.busyId.set(null);
        this.notify(
          'success',
          `Released ${this.formatUsd(res.payoutCents)} to freelancer (Fee: ${this.formatUsd(res.feeCents)}).`,
        );
        this.refreshAll();
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify('error', err?.error?.message || 'Release failed');
      },
    });
  }

  openDispute(ms: Milestone) {
    const reason = window.prompt(
      'Enter dispute reason (places escrow funds on hold):',
      'Deliverable does not match milestone acceptance criteria.',
    );
    if (!reason) return;

    this.busyId.set(ms.id);
    this.api.openDispute(ms.id, reason).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notify('info', 'Dispute opened — funds are held safely in escrow.');
        this.refreshAll();
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify('error', err?.error?.message || 'Could not open dispute');
      },
    });
  }

  openResolveModal(ms: Milestone) {
    this.resolvingMilestone.set(ms);
  }

  confirmResolveDispute() {
    const ms = this.resolvingMilestone();
    if (!ms) return;

    this.busyId.set(ms.id);
    this.api
      .resolveDispute(ms.id, {
        resolution: this.resolveForm.resolution,
        clientRefundPercent:
          this.resolveForm.resolution === 'SPLIT'
            ? Number(this.resolveForm.clientRefundPercent)
            : undefined,
        mediatorNote: this.resolveForm.mediatorNote,
      })
      .subscribe({
        next: () => {
          this.busyId.set(null);
          this.resolvingMilestone.set(null);
          this.notify('success', 'Dispute resolved and ledger balanced.');
          this.refreshAll();
        },
        error: (err) => {
          this.busyId.set(null);
          this.notify('error', err?.error?.message || 'Resolution failed');
        },
      });
  }

  downloadReceipt(ms: Milestone) {
    this.api.downloadReceipt(ms.id).subscribe({
      next: (blob) => {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `escrow-receipt-${ms.id.slice(0, 8)}.pdf`;
        a.click();
        window.URL.revokeObjectURL(url);
      },
      error: (err) =>
        this.notify('error', err?.error?.message || 'Receipt download failed'),
    });
  }

  runOverdueScan() {
    this.api.triggerOverdueScan().subscribe({
      next: (res) => {
        this.notify(
          'info',
          `Overdue scan finished: scanned ${res.scannedCount} overdue milestone(s), created ${res.createdCount} new reminder(s).`,
        );
        this.refreshAll();
      },
      error: () => this.notify('error', 'Failed to run overdue scan'),
    });
  }

  switchDemoRole(email: string) {
    this.auth.login(email, 'Password123!').subscribe({
      next: () => {
        this.notify('info', `Switched demo session to ${email}`);
        this.refreshAll();
      },
      error: () => this.notify('error', 'Demo role switch failed'),
    });
  }

  private notify(type: 'success' | 'error' | 'info', message: string) {
    this.toast.set({ type, message });
    setTimeout(() => {
      if (this.toast()?.message === message) {
        this.toast.set(null);
      }
    }, 6000);
  }
}
