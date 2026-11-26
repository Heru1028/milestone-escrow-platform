import { BadRequestException, Injectable } from '@nestjs/common';
import {
  EntryDirection,
  LedgerAccountCode,
  LedgerAccountType,
  LedgerReferenceType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface LedgerLegInput {
  accountCode: LedgerAccountCode;
  direction: EntryDirection;
  amountCents: number;
}

export interface RecordTransactionInput {
  referenceType: LedgerReferenceType;
  referenceId: string;
  description: string;
  legs: LedgerLegInput[];
}

export class UnbalancedLedgerException extends BadRequestException {
  constructor(totalDebits: number, totalCredits: number) {
    super(
      `Double-entry invariant violated: DEBIT (${totalDebits}) !== CREDIT (${totalCredits})`,
    );
  }
}

@Injectable()
export class LedgerService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Pure validation of double-entry invariant:
   * - At least 2 legs
   * - Every leg must be a positive integer in cents
   * - SUM(DEBIT) === SUM(CREDIT) (net signed balance === 0)
   */
  validateBalancedLegs(legs: LedgerLegInput[]): {
    totalDebits: number;
    totalCredits: number;
  } {
    if (!legs || legs.length < 2) {
      throw new BadRequestException(
        'A double-entry transaction requires at least two ledger legs',
      );
    }

    let totalDebits = 0;
    let totalCredits = 0;

    for (const leg of legs) {
      if (!Number.isInteger(leg.amountCents) || leg.amountCents <= 0) {
        throw new BadRequestException(
          `Ledger entry amountCents must be a positive integer, got ${leg.amountCents}`,
        );
      }
      if (leg.direction === EntryDirection.DEBIT) {
        totalDebits += leg.amountCents;
      } else if (leg.direction === EntryDirection.CREDIT) {
        totalCredits += leg.amountCents;
      } else {
        throw new BadRequestException(`Invalid entry direction: ${leg.direction}`);
      }
    }

    if (totalDebits !== totalCredits) {
      throw new UnbalancedLedgerException(totalDebits, totalCredits);
    }

    return { totalDebits, totalCredits };
  }

  /**
   * Ensures the 4 core ledger accounts exist inside the given Prisma client/tx.
   */
  async ensureSystemAccounts(
    tx: Prisma.TransactionClient | PrismaService,
  ): Promise<Map<LedgerAccountCode, string>> {
    const definitions: Array<{
      code: LedgerAccountCode;
      name: string;
      type: LedgerAccountType;
    }> = [
      {
        code: LedgerAccountCode.CLIENT_EXTERNAL,
        name: 'Client External Funding Source',
        type: LedgerAccountType.EXTERNAL,
      },
      {
        code: LedgerAccountCode.ESCROW_HOLD,
        name: 'Escrow Trust Holding Account',
        type: LedgerAccountType.LIABILITY,
      },
      {
        code: LedgerAccountCode.PLATFORM_FEE,
        name: 'Platform Fee Revenue',
        type: LedgerAccountType.REVENUE,
      },
      {
        code: LedgerAccountCode.FREELANCER_PAYOUT,
        name: 'Freelancer Connected Payouts',
        type: LedgerAccountType.PAYOUT,
      },
    ];

    const map = new Map<LedgerAccountCode, string>();
    for (const def of definitions) {
      const acc = await tx.ledgerAccount.upsert({
        where: { code: def.code },
        update: {},
        create: def,
      });
      map.set(def.code, acc.id);
    }
    return map;
  }

  /**
   * Records a strictly balanced double-entry transaction inside an existing ACID tx.
   */
  async recordTransaction(
    tx: Prisma.TransactionClient,
    input: RecordTransactionInput,
  ) {
    this.validateBalancedLegs(input.legs);
    const accountMap = await this.ensureSystemAccounts(tx);

    return tx.ledgerTransaction.create({
      data: {
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        description: input.description,
        entries: {
          create: input.legs.map((leg) => ({
            accountId: accountMap.get(leg.accountCode)!,
            direction: leg.direction,
            amountCents: leg.amountCents,
          })),
        },
      },
      include: {
        entries: {
          include: { account: true },
        },
      },
    });
  }

  /**
   * Returns complete ledger audit report with account balances, transaction journal,
   * and mathematical proof that SUM(DEBIT) - SUM(CREDIT) === 0 across the entire ledger.
   */
  async getAuditReport() {
    await this.ensureSystemAccounts(this.prisma);

    const accounts = await this.prisma.ledgerAccount.findMany({
      orderBy: { code: 'asc' },
    });

    const entries = await this.prisma.ledgerEntry.findMany({
      include: { account: true },
    });

    const totalsByAccount = new Map<
      string,
      { debitsCents: number; creditsCents: number }
    >();
    for (const acc of accounts) {
      totalsByAccount.set(acc.id, { debitsCents: 0, creditsCents: 0 });
    }

    let globalDebitsCents = 0;
    let globalCreditsCents = 0;

    for (const entry of entries) {
      const bucket = totalsByAccount.get(entry.accountId);
      if (entry.direction === EntryDirection.DEBIT) {
        globalDebitsCents += entry.amountCents;
        if (bucket) bucket.debitsCents += entry.amountCents;
      } else {
        globalCreditsCents += entry.amountCents;
        if (bucket) bucket.creditsCents += entry.amountCents;
      }
    }

    const accountSummaries = accounts.map((acc) => {
      const bucket = totalsByAccount.get(acc.id) ?? {
        debitsCents: 0,
        creditsCents: 0,
      };
      return {
        id: acc.id,
        code: acc.code,
        name: acc.name,
        type: acc.type,
        debitsCents: bucket.debitsCents,
        creditsCents: bucket.creditsCents,
        // Credit-normal balance for ESCROW_HOLD, PLATFORM_FEE, FREELANCER_PAYOUT;
        // CLIENT_EXTERNAL will be negative (total funded) minus refunds.
        balanceCents: bucket.creditsCents - bucket.debitsCents,
      };
    });

    const transactions = await this.prisma.ledgerTransaction.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        entries: {
          include: { account: true },
          orderBy: { direction: 'asc' },
        },
      },
    });

    const netImbalanceCents = globalDebitsCents - globalCreditsCents;

    return {
      isBalanced: netImbalanceCents === 0,
      globalDebitsCents,
      globalCreditsCents,
      netImbalanceCents,
      totalEntries: entries.length,
      accounts: accountSummaries,
      transactions: transactions.map((tx) => ({
        id: tx.id,
        referenceType: tx.referenceType,
        referenceId: tx.referenceId,
        description: tx.description,
        createdAt: tx.createdAt,
        entries: tx.entries.map((e) => ({
          id: e.id,
          accountCode: e.account.code,
          accountName: e.account.name,
          direction: e.direction,
          amountCents: e.amountCents,
        })),
      })),
    };
  }
}
