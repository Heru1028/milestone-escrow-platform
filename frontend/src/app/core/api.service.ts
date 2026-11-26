import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import {
  Contract,
  LedgerAuditReport,
  Milestone,
  ReminderLogItem,
  User,
} from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  constructor(private readonly http: HttpClient) {}

  getPaymentMode() {
    return this.http.get<{ mode: 'SIMULATOR' | 'STRIPE' }>('/api/payments/mode');
  }

  getFreelancers() {
    return this.http.get<User[]>('/api/auth/users?role=FREELANCER');
  }

  getContracts() {
    return this.http.get<Contract[]>('/api/contracts');
  }

  createContract(payload: {
    title: string;
    description: string;
    freelancerId: string;
    platformFeeBps: number;
    milestones: Array<{
      title: string;
      description: string;
      amountCents: number;
      dueDate: string;
    }>;
  }) {
    return this.http.post<Contract>('/api/contracts', payload);
  }

  addMilestone(
    contractId: string,
    payload: {
      title: string;
      description: string;
      amountCents: number;
      dueDate: string;
    },
  ) {
    return this.http.post<Milestone>(
      `/api/contracts/${contractId}/milestones`,
      payload,
    );
  }

  fundMilestone(milestoneId: string, idempotencyKey: string) {
    const headers = new HttpHeaders({ 'Idempotency-Key': idempotencyKey });
    return this.http.post<any>(
      `/api/milestones/${milestoneId}/fund`,
      {},
      { headers },
    );
  }

  submitDeliverable(milestoneId: string, deliverableNote: string) {
    return this.http.post<Milestone>(`/api/milestones/${milestoneId}/submit`, {
      deliverableNote,
    });
  }

  releaseMilestone(milestoneId: string, idempotencyKey: string) {
    const headers = new HttpHeaders({ 'Idempotency-Key': idempotencyKey });
    return this.http.post<any>(
      `/api/milestones/${milestoneId}/release`,
      {},
      { headers },
    );
  }

  openDispute(milestoneId: string, reason: string) {
    return this.http.post<Milestone>(`/api/milestones/${milestoneId}/dispute`, {
      reason,
    });
  }

  resolveDispute(
    milestoneId: string,
    payload: {
      resolution: 'REFUND_CLIENT' | 'RELEASE_FREELANCER' | 'SPLIT';
      clientRefundPercent?: number;
      mediatorNote?: string;
    },
  ) {
    return this.http.post<any>(
      `/api/milestones/${milestoneId}/resolve`,
      payload,
    );
  }

  downloadReceipt(milestoneId: string) {
    return this.http.get(`/api/milestones/${milestoneId}/receipt`, {
      responseType: 'blob',
    });
  }

  getLedgerAudit() {
    return this.http.get<LedgerAuditReport>('/api/ledger/audit');
  }

  getReminders() {
    return this.http.get<ReminderLogItem[]>('/api/reminders');
  }

  triggerOverdueScan() {
    return this.http.post<{
      scannedCount: number;
      createdCount: number;
      reminders: ReminderLogItem[];
    }>('/api/reminders/scan', {});
  }
}
