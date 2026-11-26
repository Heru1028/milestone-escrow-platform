import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { MilestoneStatus, Role } from '@prisma/client';
import { DisputeResolutionType } from './milestones.dto';
import { MilestonesService } from './milestones.service';

describe('MilestonesService (State Machine & Dispute Guards)', () => {
  let service: MilestonesService;
  let mockPrisma: any;
  let mockLedger: any;
  let mockIdempotency: any;
  let mockPayments: any;

  beforeEach(() => {
    mockPrisma = {
      milestone: { findUnique: jest.fn(), update: jest.fn() },
      $transaction: jest.fn((cb) => cb(mockPrisma)),
    };
    mockLedger = {
      recordTransaction: jest.fn().mockResolvedValue({ id: 'tx-100' }),
    };
    mockIdempotency = {
      execute: jest.fn(({ handler }) => handler()),
    };
    mockPayments = {
      chargeMilestone: jest.fn().mockResolvedValue({
        mode: 'SIMULATOR',
        externalIntentId: 'sim_pi_123',
        status: 'succeeded',
      }),
      transferToFreelancer: jest.fn().mockResolvedValue({
        mode: 'SIMULATOR',
        externalTransferId: 'sim_tr_123',
        status: 'transferred',
      }),
    };

    service = new MilestonesService(
      mockPrisma,
      mockLedger,
      mockIdempotency,
      mockPayments,
    );
  });

  it('prevents releasing a DRAFT (unfunded) milestone', async () => {
    mockPrisma.milestone.findUnique.mockResolvedValue({
      id: 'ms-1',
      status: MilestoneStatus.DRAFT,
      amountCents: 100000,
      contract: { clientId: 'client-1', platformFeeBps: 1000, freelancer: {} },
      paymentRecords: [],
    });

    await expect(service.releaseMilestone('ms-1', 'client-1')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('prevents releasing a DISPUTED milestone', async () => {
    mockPrisma.milestone.findUnique.mockResolvedValue({
      id: 'ms-1',
      status: MilestoneStatus.DISPUTED,
      amountCents: 100000,
      contract: { clientId: 'client-1', platformFeeBps: 1000, freelancer: {} },
      paymentRecords: [],
    });

    await expect(service.releaseMilestone('ms-1', 'client-1')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('prevents a non-client from funding a milestone', async () => {
    mockPrisma.milestone.findUnique.mockResolvedValue({
      id: 'ms-1',
      status: MilestoneStatus.DRAFT,
      amountCents: 100000,
      contract: { clientId: 'client-1', freelancerId: 'freelancer-1' },
    });

    await expect(service.fundMilestone('ms-1', 'freelancer-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('resolves a DISPUTED milestone with a 50/50 split and balanced ledger legs', async () => {
    mockPrisma.milestone.findUnique.mockResolvedValue({
      id: 'ms-1',
      title: 'API Phase',
      status: MilestoneStatus.DISPUTED,
      amountCents: 100000,
      disputeReason: 'Scope disagreement',
      contract: {
        clientId: 'client-1',
        platformFeeBps: 1000,
        freelancer: { stripeAccountId: 'acct_123' },
      },
      paymentRecords: [],
    });
    mockPrisma.milestone.update.mockResolvedValue({
      id: 'ms-1',
      status: MilestoneStatus.RELEASED,
    });

    const res = await service.resolveDispute('ms-1', {
      resolution: DisputeResolutionType.SPLIT,
      clientRefundPercent: 50,
      mediatorNote: 'Agreed 50/50',
    });

    expect(res.clientRefundCents).toBe(50000);
    expect(res.feeCents).toBe(5000);
    expect(res.freelancerNetCents).toBe(45000);
    expect(mockLedger.recordTransaction).toHaveBeenCalledTimes(1);
    const legs = mockLedger.recordTransaction.mock.calls[0][1].legs;
    const debits = legs
      .filter((l: any) => l.direction === 'DEBIT')
      .reduce((s: number, l: any) => s + l.amountCents, 0);
    const credits = legs
      .filter((l: any) => l.direction === 'CREDIT')
      .reduce((s: number, l: any) => s + l.amountCents, 0);
    expect(debits).toBe(100000);
    expect(credits).toBe(100000);
  });

  it('blocks non-participants from opening a dispute', async () => {
    mockPrisma.milestone.findUnique.mockResolvedValue({
      id: 'ms-1',
      status: MilestoneStatus.FUNDED,
      contract: { clientId: 'client-1', freelancerId: 'freelancer-1' },
    });

    await expect(
      service.openDispute(
        'ms-1',
        { userId: 'stranger-1', role: Role.CLIENT },
        { reason: 'Test' },
      ),
    ).rejects.toThrow(ForbiddenException);
  });
});
