import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EntryDirection,
  LedgerAccountCode,
  LedgerReferenceType,
  MilestoneStatus,
  Prisma,
  Role,
} from '@prisma/client';
import { IdempotencyService } from '../idempotency/idempotency.service';
import { LedgerLegInput, LedgerService } from '../ledger/ledger.service';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  AddMilestoneDto,
  DisputeResolutionType,
  OpenDisputeDto,
  ResolveDisputeDto,
  SubmitDeliverableDto,
} from './milestones.dto';

@Injectable()
export class MilestonesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledgerService: LedgerService,
    private readonly idempotencyService: IdempotencyService,
    private readonly paymentsService: PaymentsService,
  ) {}

  async addMilestone(
    contractId: string,
    clientId: string,
    dto: AddMilestoneDto,
  ) {
    const contract = await this.prisma.contract.findUnique({
      where: { id: contractId },
    });
    if (!contract) {
      throw new NotFoundException('Contract not found');
    }
    if (contract.clientId !== clientId) {
      throw new ForbiddenException('Only the contract client can add milestones');
    }

    return this.prisma.milestone.create({
      data: {
        contractId,
        title: dto.title.trim(),
        description: dto.description.trim(),
        amountCents: dto.amountCents,
        dueDate: new Date(dto.dueDate),
      },
      include: { paymentRecords: true },
    });
  }

  async fundMilestone(
    milestoneId: string,
    userId: string,
    idempotencyKey?: string,
  ) {
    return this.idempotencyService.execute({
      userId,
      key: idempotencyKey,
      method: 'POST',
      path: `/api/milestones/${milestoneId}/fund`,
      payload: { milestoneId },
      handler: async () => {
        const milestone = await this.prisma.milestone.findUnique({
          where: { id: milestoneId },
          include: { contract: true },
        });
        if (!milestone) {
          throw new NotFoundException('Milestone not found');
        }
        if (milestone.contract.clientId !== userId) {
          throw new ForbiddenException(
            'Only the contract client can fund this milestone',
          );
        }
        if (milestone.status !== MilestoneStatus.DRAFT) {
          throw new BadRequestException(
            `Milestone cannot be funded from status ${milestone.status}`,
          );
        }

        const charge = await this.paymentsService.chargeMilestone({
          milestoneId: milestone.id,
          contractId: milestone.contractId,
          amountCents: milestone.amountCents,
          idempotencyKey,
        });

        return this.prisma.$transaction(
          async (tx) => {
            const updatedMilestone = await tx.milestone.update({
              where: { id: milestone.id },
              data: {
                status: MilestoneStatus.FUNDED,
                fundedAt: new Date(),
              },
              include: { paymentRecords: true },
            });

            const paymentRecord = await tx.paymentRecord.create({
              data: {
                milestoneId: milestone.id,
                mode: charge.mode,
                externalIntentId: charge.externalIntentId,
                amountCents: milestone.amountCents,
                status: charge.status,
              },
            });

            const ledgerTx = await this.ledgerService.recordTransaction(tx, {
              referenceType: LedgerReferenceType.MILESTONE_FUND,
              referenceId: milestone.id,
              description: `Escrow funded for milestone "${milestone.title}"`,
              legs: [
                {
                  accountCode: LedgerAccountCode.CLIENT_EXTERNAL,
                  direction: EntryDirection.DEBIT,
                  amountCents: milestone.amountCents,
                },
                {
                  accountCode: LedgerAccountCode.ESCROW_HOLD,
                  direction: EntryDirection.CREDIT,
                  amountCents: milestone.amountCents,
                },
              ],
            });

            return {
              milestone: updatedMilestone,
              paymentRecord,
              ledgerTransactionId: ledgerTx.id,
            };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      },
    });
  }

  async submitDeliverable(
    milestoneId: string,
    freelancerId: string,
    dto: SubmitDeliverableDto,
  ) {
    const milestone = await this.prisma.milestone.findUnique({
      where: { id: milestoneId },
      include: { contract: true },
    });
    if (!milestone) {
      throw new NotFoundException('Milestone not found');
    }
    if (milestone.contract.freelancerId !== freelancerId) {
      throw new ForbiddenException(
        'Only the assigned freelancer can submit deliverables',
      );
    }
    if (milestone.status !== MilestoneStatus.FUNDED) {
      throw new BadRequestException(
        `Milestone must be FUNDED before submitting work (current: ${milestone.status})`,
      );
    }

    return this.prisma.milestone.update({
      where: { id: milestone.id },
      data: {
        status: MilestoneStatus.SUBMITTED,
        deliverableNote: dto.deliverableNote.trim(),
      },
      include: { paymentRecords: true },
    });
  }

  async releaseMilestone(
    milestoneId: string,
    userId: string,
    idempotencyKey?: string,
  ) {
    return this.idempotencyService.execute({
      userId,
      key: idempotencyKey,
      method: 'POST',
      path: `/api/milestones/${milestoneId}/release`,
      payload: { milestoneId },
      handler: async () => {
        const milestone = await this.prisma.milestone.findUnique({
          where: { id: milestoneId },
          include: {
            contract: { include: { freelancer: true } },
            paymentRecords: { orderBy: { createdAt: 'desc' } },
          },
        });
        if (!milestone) {
          throw new NotFoundException('Milestone not found');
        }
        if (milestone.contract.clientId !== userId) {
          throw new ForbiddenException(
            'Only the contract client can release escrow funds',
          );
        }
        if (
          milestone.status !== MilestoneStatus.FUNDED &&
          milestone.status !== MilestoneStatus.SUBMITTED
        ) {
          throw new BadRequestException(
            `Milestone cannot be released from status ${milestone.status}`,
          );
        }

        const feeCents = Math.round(
          (milestone.amountCents * milestone.contract.platformFeeBps) / 10000,
        );
        const payoutCents = milestone.amountCents - feeCents;

        const transfer = await this.paymentsService.transferToFreelancer({
          milestoneId: milestone.id,
          amountCents: payoutCents,
          destinationStripeAccountId:
            milestone.contract.freelancer.stripeAccountId,
        });

        return this.prisma.$transaction(
          async (tx) => {
            const updatedMilestone = await tx.milestone.update({
              where: { id: milestone.id },
              data: {
                status: MilestoneStatus.RELEASED,
                releasedAt: new Date(),
              },
              include: { paymentRecords: true },
            });

            if (milestone.paymentRecords[0]) {
              await tx.paymentRecord.update({
                where: { id: milestone.paymentRecords[0].id },
                data: {
                  externalTransferId: transfer.externalTransferId,
                  status: 'released',
                },
              });
            }

            const legs: LedgerLegInput[] = [
              {
                accountCode: LedgerAccountCode.ESCROW_HOLD,
                direction: EntryDirection.DEBIT,
                amountCents: milestone.amountCents,
              },
              {
                accountCode: LedgerAccountCode.FREELANCER_PAYOUT,
                direction: EntryDirection.CREDIT,
                amountCents: payoutCents,
              },
            ];
            if (feeCents > 0) {
              legs.push({
                accountCode: LedgerAccountCode.PLATFORM_FEE,
                direction: EntryDirection.CREDIT,
                amountCents: feeCents,
              });
            }

            const ledgerTx = await this.ledgerService.recordTransaction(tx, {
              referenceType: LedgerReferenceType.MILESTONE_RELEASE,
              referenceId: milestone.id,
              description: `Escrow released for "${milestone.title}" (fee: ${feeCents}c, payout: ${payoutCents}c)`,
              legs,
            });

            return {
              milestone: updatedMilestone,
              feeCents,
              payoutCents,
              transfer,
              ledgerTransactionId: ledgerTx.id,
            };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      },
    });
  }

  async openDispute(
    milestoneId: string,
    user: { userId: string; role: Role },
    dto: OpenDisputeDto,
  ) {
    const milestone = await this.prisma.milestone.findUnique({
      where: { id: milestoneId },
      include: { contract: true },
    });
    if (!milestone) {
      throw new NotFoundException('Milestone not found');
    }
    if (
      user.role !== Role.ADMIN &&
      milestone.contract.clientId !== user.userId &&
      milestone.contract.freelancerId !== user.userId
    ) {
      throw new ForbiddenException('Not a participant in this contract');
    }
    if (
      milestone.status !== MilestoneStatus.FUNDED &&
      milestone.status !== MilestoneStatus.SUBMITTED
    ) {
      throw new BadRequestException(
        `Only FUNDED or SUBMITTED milestones can be disputed (current: ${milestone.status})`,
      );
    }

    return this.prisma.milestone.update({
      where: { id: milestone.id },
      data: {
        status: MilestoneStatus.DISPUTED,
        disputeReason: dto.reason.trim(),
      },
      include: { paymentRecords: true },
    });
  }

  async resolveDispute(milestoneId: string, dto: ResolveDisputeDto) {
    const milestone = await this.prisma.milestone.findUnique({
      where: { id: milestoneId },
      include: {
        contract: { include: { freelancer: true } },
        paymentRecords: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!milestone) {
      throw new NotFoundException('Milestone not found');
    }
    if (milestone.status !== MilestoneStatus.DISPUTED) {
      throw new BadRequestException(
        `Milestone is not in DISPUTED state (current: ${milestone.status})`,
      );
    }

    const total = milestone.amountCents;
    let clientRefundCents = 0;
    let freelancerGrossCents = 0;

    if (dto.resolution === DisputeResolutionType.REFUND_CLIENT) {
      clientRefundCents = total;
    } else if (dto.resolution === DisputeResolutionType.RELEASE_FREELANCER) {
      freelancerGrossCents = total;
    } else {
      const pct = dto.clientRefundPercent ?? 50;
      clientRefundCents = Math.round((total * pct) / 100);
      freelancerGrossCents = total - clientRefundCents;
    }

    const feeCents =
      freelancerGrossCents > 0
        ? Math.round(
            (freelancerGrossCents * milestone.contract.platformFeeBps) / 10000,
          )
        : 0;
    const freelancerNetCents = freelancerGrossCents - feeCents;

    const transfer =
      freelancerNetCents > 0
        ? await this.paymentsService.transferToFreelancer({
            milestoneId: milestone.id,
            amountCents: freelancerNetCents,
            destinationStripeAccountId:
              milestone.contract.freelancer.stripeAccountId,
          })
        : null;

    return this.prisma.$transaction(
      async (tx) => {
        const finalStatus =
          dto.resolution === DisputeResolutionType.REFUND_CLIENT
            ? MilestoneStatus.REFUNDED
            : MilestoneStatus.RELEASED;

        const updatedMilestone = await tx.milestone.update({
          where: { id: milestone.id },
          data: {
            status: finalStatus,
            releasedAt: new Date(),
            disputeReason: dto.mediatorNote
              ? `${milestone.disputeReason ?? ''} [Resolved: ${dto.mediatorNote}]`
              : milestone.disputeReason,
          },
          include: { paymentRecords: true },
        });

        const legs: LedgerLegInput[] = [
          {
            accountCode: LedgerAccountCode.ESCROW_HOLD,
            direction: EntryDirection.DEBIT,
            amountCents: total,
          },
        ];

        if (clientRefundCents > 0) {
          legs.push({
            accountCode: LedgerAccountCode.CLIENT_EXTERNAL,
            direction: EntryDirection.CREDIT,
            amountCents: clientRefundCents,
          });
        }
        if (feeCents > 0) {
          legs.push({
            accountCode: LedgerAccountCode.PLATFORM_FEE,
            direction: EntryDirection.CREDIT,
            amountCents: feeCents,
          });
        }
        if (freelancerNetCents > 0) {
          legs.push({
            accountCode: LedgerAccountCode.FREELANCER_PAYOUT,
            direction: EntryDirection.CREDIT,
            amountCents: freelancerNetCents,
          });
        }

        const ledgerTx = await this.ledgerService.recordTransaction(tx, {
          referenceType:
            dto.resolution === DisputeResolutionType.REFUND_CLIENT
              ? LedgerReferenceType.DISPUTE_REFUND
              : LedgerReferenceType.DISPUTE_SPLIT,
          referenceId: milestone.id,
          description: `Dispute resolved (${dto.resolution}) for "${milestone.title}"`,
          legs,
        });

        return {
          milestone: updatedMilestone,
          clientRefundCents,
          feeCents,
          freelancerNetCents,
          transfer,
          ledgerTransactionId: ledgerTx.id,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}
