import { BadRequestException } from '@nestjs/common';
import {
  EntryDirection,
  LedgerAccountCode,
  LedgerReferenceType,
} from '@prisma/client';
import { LedgerService } from './ledger.service';

describe('LedgerService (Double-Entry Invariants)', () => {
  let service: LedgerService;
  let mockPrisma: any;
  let mockTx: any;

  beforeEach(() => {
    const accountIdMap: Record<string, string> = {
      [LedgerAccountCode.CLIENT_EXTERNAL]: 'acc-client',
      [LedgerAccountCode.ESCROW_HOLD]: 'acc-escrow',
      [LedgerAccountCode.PLATFORM_FEE]: 'acc-fee',
      [LedgerAccountCode.FREELANCER_PAYOUT]: 'acc-payout',
    };
    const upsertMock = jest.fn().mockImplementation(({ where }) =>
      Promise.resolve({
        id: accountIdMap[where.code],
        code: where.code,
      }),
    );

    mockPrisma = {
      ledgerAccount: { findMany: jest.fn(), upsert: upsertMock },
      ledgerEntry: { findMany: jest.fn() },
      ledgerTransaction: { findMany: jest.fn() },
    };
    mockTx = {
      ledgerAccount: {
        upsert: upsertMock,
        findMany: jest.fn().mockResolvedValue([
          { id: 'acc-client', code: LedgerAccountCode.CLIENT_EXTERNAL },
          { id: 'acc-escrow', code: LedgerAccountCode.ESCROW_HOLD },
          { id: 'acc-fee', code: LedgerAccountCode.PLATFORM_FEE },
          { id: 'acc-payout', code: LedgerAccountCode.FREELANCER_PAYOUT },
        ]),
      },
      ledgerTransaction: {
        create: jest.fn().mockImplementation(({ data }) => ({
          id: 'tx-1',
          ...data,
        })),
      },
    };
    service = new LedgerService(mockPrisma);
  });

  it('records a balanced milestone funding transaction (DEBIT === CREDIT)', async () => {
    const result = await service.recordTransaction(mockTx, {
      referenceType: LedgerReferenceType.MILESTONE_FUND,
      referenceId: 'ms-1',
      description: 'Fund milestone $1000',
      legs: [
        {
          accountCode: LedgerAccountCode.CLIENT_EXTERNAL,
          direction: EntryDirection.DEBIT,
          amountCents: 100000,
        },
        {
          accountCode: LedgerAccountCode.ESCROW_HOLD,
          direction: EntryDirection.CREDIT,
          amountCents: 100000,
        },
      ],
    });

    expect(result.id).toBe('tx-1');
    expect(mockTx.ledgerTransaction.create).toHaveBeenCalledTimes(1);
  });

  it('records a balanced 3-leg release transaction (escrow -> fee + payout)', async () => {
    await service.recordTransaction(mockTx, {
      referenceType: LedgerReferenceType.MILESTONE_RELEASE,
      referenceId: 'ms-1',
      description: 'Release milestone $1000 (10% fee)',
      legs: [
        {
          accountCode: LedgerAccountCode.ESCROW_HOLD,
          direction: EntryDirection.DEBIT,
          amountCents: 100000,
        },
        {
          accountCode: LedgerAccountCode.PLATFORM_FEE,
          direction: EntryDirection.CREDIT,
          amountCents: 10000,
        },
        {
          accountCode: LedgerAccountCode.FREELANCER_PAYOUT,
          direction: EntryDirection.CREDIT,
          amountCents: 90000,
        },
      ],
    });

    expect(mockTx.ledgerTransaction.create).toHaveBeenCalledTimes(1);
  });

  it('rejects unbalanced ledger entries where SUM(DEBIT) !== SUM(CREDIT)', async () => {
    await expect(
      service.recordTransaction(mockTx, {
        referenceType: LedgerReferenceType.MILESTONE_RELEASE,
        referenceId: 'ms-1',
        description: 'Broken transaction',
        legs: [
          {
            accountCode: LedgerAccountCode.ESCROW_HOLD,
            direction: EntryDirection.DEBIT,
            amountCents: 100000,
          },
          {
            accountCode: LedgerAccountCode.FREELANCER_PAYOUT,
            direction: EntryDirection.CREDIT,
            amountCents: 99999,
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
    expect(mockTx.ledgerTransaction.create).not.toHaveBeenCalled();
  });

  it('rejects non-positive or non-integer cent amounts', async () => {
    await expect(
      service.recordTransaction(mockTx, {
        referenceType: LedgerReferenceType.MILESTONE_FUND,
        referenceId: 'ms-1',
        description: 'Invalid amount',
        legs: [
          {
            accountCode: LedgerAccountCode.CLIENT_EXTERNAL,
            direction: EntryDirection.DEBIT,
            amountCents: 100.5,
          },
          {
            accountCode: LedgerAccountCode.ESCROW_HOLD,
            direction: EntryDirection.CREDIT,
            amountCents: 100.5,
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('computes a balanced global audit report summing to 0', async () => {
    mockPrisma.ledgerAccount.findMany.mockResolvedValue([
      { id: 'acc-client', code: LedgerAccountCode.CLIENT_EXTERNAL, name: 'Client', type: 'EXTERNAL' },
      { id: 'acc-escrow', code: LedgerAccountCode.ESCROW_HOLD, name: 'Escrow', type: 'LIABILITY' },
      { id: 'acc-fee', code: LedgerAccountCode.PLATFORM_FEE, name: 'Fee', type: 'REVENUE' },
      { id: 'acc-payout', code: LedgerAccountCode.FREELANCER_PAYOUT, name: 'Payout', type: 'PAYOUT' },
    ]);
    mockPrisma.ledgerEntry.findMany.mockResolvedValue([
      { accountId: 'acc-client', direction: EntryDirection.DEBIT, amountCents: 100000 },
      { accountId: 'acc-escrow', direction: EntryDirection.CREDIT, amountCents: 100000 },
      { accountId: 'acc-escrow', direction: EntryDirection.DEBIT, amountCents: 100000 },
      { accountId: 'acc-fee', direction: EntryDirection.CREDIT, amountCents: 10000 },
      { accountId: 'acc-payout', direction: EntryDirection.CREDIT, amountCents: 90000 },
    ]);
    mockPrisma.ledgerTransaction.findMany.mockResolvedValue([]);

    const report = await service.getAuditReport();
    expect(report.isBalanced).toBe(true);
    expect(report.netImbalanceCents).toBe(0);
    const escrow = report.accounts.find((a) => a.code === LedgerAccountCode.ESCROW_HOLD);
    const fee = report.accounts.find((a) => a.code === LedgerAccountCode.PLATFORM_FEE);
    const payout = report.accounts.find((a) => a.code === LedgerAccountCode.FREELANCER_PAYOUT);
    expect(escrow?.balanceCents).toBe(0);
    expect(fee?.balanceCents).toBe(10000);
    expect(payout?.balanceCents).toBe(90000);
  });
});
