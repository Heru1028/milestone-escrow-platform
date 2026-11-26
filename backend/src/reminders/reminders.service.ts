import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { MilestoneStatus, ReminderType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class RemindersService {
  private readonly logger = new Logger(RemindersService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron(CronExpression.EVERY_HOUR)
  async handleHourlyOverdueScan() {
    const result = await this.scanOverdueMilestones();
    if (result.createdCount > 0) {
      this.logger.log(
        `Scheduled overdue scan logged ${result.createdCount} reminder(s)`,
      );
    }
  }

  async scanOverdueMilestones(now = new Date()) {
    const overdueMilestones = await this.prisma.milestone.findMany({
      where: {
        dueDate: { lt: now },
        status: { in: [MilestoneStatus.DRAFT, MilestoneStatus.SUBMITTED] },
      },
      include: {
        contract: {
          include: {
            client: { select: { email: true, fullName: true } },
            freelancer: { select: { email: true, fullName: true } },
          },
        },
      },
    });

    const startOfDay = new Date(now);
    startOfDay.setUTCHours(0, 0, 0, 0);

    const createdReminders: any[] = [];

    for (const ms of overdueMilestones) {
      const reminderType =
        ms.status === MilestoneStatus.DRAFT
          ? ReminderType.OVERDUE_FUNDING
          : ReminderType.OVERDUE_APPROVAL;

      const existingToday = await this.prisma.reminderLog.findFirst({
        where: {
          milestoneId: ms.id,
          reminderType,
          createdAt: { gte: startOfDay },
        },
      });

      if (existingToday) {
        continue;
      }

      const recipientEmail = ms.contract.client.email;
      const amountFormatted = `$${(ms.amountCents / 100).toFixed(2)}`;
      const message =
        reminderType === ReminderType.OVERDUE_FUNDING
          ? `Action required: Milestone "${ms.title}" (${amountFormatted}) is past its due date and still awaiting escrow funding.`
          : `Approval reminder: Deliverable for "${ms.title}" (${amountFormatted}) is past due for client review and payout release.`;

      const log = await this.prisma.reminderLog.create({
        data: {
          milestoneId: ms.id,
          recipientEmail,
          reminderType,
          message,
          channel: 'UI_LOG',
        },
      });
      createdReminders.push(log);
    }

    return {
      scannedCount: overdueMilestones.length,
      createdCount: createdReminders.length,
      reminders: createdReminders,
    };
  }

  async listReminders() {
    return this.prisma.reminderLog.findMany({
      include: {
        milestone: {
          select: {
            id: true,
            title: true,
            status: true,
            amountCents: true,
            dueDate: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }
}
