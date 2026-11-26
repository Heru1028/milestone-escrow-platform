import { CommonModule } from '@angular/common';
import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { Role } from '../../core/models';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="min-h-screen bg-slate-950 flex items-center justify-center p-6">
      <div class="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-2xl">
        <div class="flex items-center gap-3 mb-6">
          <div class="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 font-bold text-lg">
            E
          </div>
          <div>
            <h1 class="text-xl font-bold text-white tracking-tight">EscrowFlow</h1>
            <p class="text-xs text-slate-400">Milestone Escrow & Double-Entry Ledger</p>
          </div>
        </div>

        <div class="flex rounded-lg bg-slate-950 p-1 mb-6 border border-slate-800">
          <button
            type="button"
            (click)="mode.set('login')"
            [class]="mode() === 'login' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'"
            class="flex-1 py-2 text-sm font-medium rounded-md transition"
          >
            Sign In
          </button>
          <button
            type="button"
            (click)="mode.set('register')"
            [class]="mode() === 'register' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'"
            class="flex-1 py-2 text-sm font-medium rounded-md transition"
          >
            Create Account
          </button>
        </div>

        @if (error()) {
          <div class="mb-4 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
            {{ error() }}
          </div>
        }

        <form (ngSubmit)="submit()" class="space-y-4">
          @if (mode() === 'register') {
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1">Full Name</label>
              <input
                [(ngModel)]="fullName"
                name="fullName"
                required
                placeholder="Jane Doe"
                class="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-white text-sm focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1">Role</label>
              <select
                [(ngModel)]="role"
                name="role"
                class="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-white text-sm focus:outline-none focus:border-emerald-500"
              >
                <option value="CLIENT">Client (Funds & Releases Milestones)</option>
                <option value="FREELANCER">Freelancer (Submits Deliverables)</option>
              </select>
            </div>
          }

          <div>
            <label class="block text-xs font-medium text-slate-400 mb-1">Email</label>
            <input
              [(ngModel)]="email"
              name="email"
              type="email"
              required
              placeholder="client@demo.com"
              class="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-white text-sm focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label class="block text-xs font-medium text-slate-400 mb-1">Password</label>
            <input
              [(ngModel)]="password"
              name="password"
              type="password"
              required
              placeholder="••••••••"
              class="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-white text-sm focus:outline-none focus:border-emerald-500"
            />
          </div>

          <button
            type="submit"
            [disabled]="loading()"
            class="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm transition"
          >
            {{ loading() ? 'Please wait...' : mode() === 'login' ? 'Sign In' : 'Create Account' }}
          </button>
        </form>

        <div class="mt-6 pt-6 border-t border-slate-800">
          <p class="text-xs text-slate-400 mb-3 text-center">
            Quick Demo Accounts (Seeded · Password: <code class="text-slate-300">Password123!</code>)
          </p>
          <div class="grid grid-cols-3 gap-2">
            <button
              type="button"
              (click)="demoLogin('client@demo.com')"
              class="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-emerald-300 border border-slate-700 transition"
            >
              Client
            </button>
            <button
              type="button"
              (click)="demoLogin('freelancer@demo.com')"
              class="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-sky-300 border border-slate-700 transition"
            >
              Freelancer
            </button>
            <button
              type="button"
              (click)="demoLogin('admin@demo.com')"
              class="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-amber-300 border border-slate-700 transition"
            >
              Mediator
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class LoginComponent {
  mode = signal<'login' | 'register'>('login');
  loading = signal(false);
  error = signal<string | null>(null);

  email = 'client@demo.com';
  password = 'Password123!';
  fullName = '';
  role: Role = 'CLIENT';

  constructor(
    private readonly auth: AuthService,
    private readonly router: Router,
  ) {}

  demoLogin(demoEmail: string) {
    this.mode.set('login');
    this.email = demoEmail;
    this.password = 'Password123!';
    this.submit();
  }

  submit() {
    this.error.set(null);
    this.loading.set(true);

    const req$ =
      this.mode() === 'login'
        ? this.auth.login(this.email, this.password)
        : this.auth.register({
            email: this.email,
            password: this.password,
            fullName: this.fullName,
            role: this.role,
          });

    req$.subscribe({
      next: () => {
        this.loading.set(false);
        this.router.navigate(['/dashboard']);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.message || 'Authentication failed');
      },
    });
  }
}
