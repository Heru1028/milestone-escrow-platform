export type Role = 'CLIENT' | 'FREELANCER' | 'ADMIN';

export type MilestoneStatus =
  | 'DRAFT'
  | 'FUNDED'
  | 'SUBMITTED'
  | 'DISPUTED'
  | 'RELEASED'
  | 'REFUNDED';

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  stripeAccountId?: string | null;
}

export interface AuthResponse {
  accessToken: string;
  user: User;
}

export interface PaymentRecord {
  id: string;
  mode: 'SIMULATOR' | 'STRIPE';
  externalIntentId: string;
  externalTransferId?: string | null;
  amountCents: number;
  status: string;
  createdAt: string;
}

export interface Milestone {
  id: string;
  contractId: string;
  title: string;
  description: string;
  amountCents: number;
  dueDate: string;
  status: MilestoneStatus;
  deliverableNote?: string | null;
  disputeReason?: string | null;
  fundedAt?: string | null;
  releasedAt?: string | null;
  paymentRecords?: PaymentRecord[];
}

export interface Contract {
  id: string;
  title: string;
  description: string;
  platformFeeBps: number;
  status: string;
  client: User;
  freelancer: User;
  milestones: Milestone[];
  createdAt: string;
}

export interface LedgerAccountSummary {
  id: string;
  code: 'CLIENT_EXTERNAL' | 'ESCROW_HOLD' | 'PLATFORM_FEE' | 'FREELANCER_PAYOUT';
  name: string;
  type: string;
  debitsCents: number;
  creditsCents: number;
  balanceCents: number;
}

export interface LedgerEntryItem {
  id: string;
  direction: 'DEBIT' | 'CREDIT';
  amountCents: number;
  account: { code: string; name: string };
}

export interface LedgerTransactionItem {
  id: string;
  referenceType: string;
  referenceId: string;
  description: string;
  createdAt: string;
  entries: LedgerEntryItem[];
}

export interface LedgerAuditReport {
  isBalanced: boolean;
  globalDebitsCents: number;
  globalCreditsCents: number;
  netImbalanceCents: number;
  totalEntries: number;
  accounts: LedgerAccountSummary[];
  transactions: LedgerTransactionItem[];
}

export interface ReminderLogItem {
  id: string;
  milestoneId: string;
  recipientEmail: string;
  reminderType: 'OVERDUE_FUNDING' | 'OVERDUE_APPROVAL';
  message: string;
  channel: string;
  createdAt: string;
  milestone?: {
    id: string;
    title: string;
    status: MilestoneStatus;
    amountCents: number;
    dueDate: string;
  };
}
