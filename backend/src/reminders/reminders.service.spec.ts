import { MilestoneStatus, ReminderType } from '@prisma/client';
import { RemindersService } from './reminders.service';

describe('RemindersService (Overdue Milestone Cron)', () => {
  it('creates overdue reminders and skips duplicates on the same day', async () => {
    const created: any[] = [];
    const mockPrisma: any = {
      milestone: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'ms-overdue-1',
            title: 'Architecture Spec',
            amountCents: 150000,
            dueDate: new Date('2026-11-20T00:00:00Z'),
            status: MilestoneStatus.DRAFT,
            contract: {
              client: { email: 'client@demo.com' },
              freelancer: { email: 'freelancer@demo.com' },
            },
          },
        ]),
      },
      reminderLog: {
        findFirst: jest.fn(({ where }) =>
          Promise.resolve(
            created.find(
              (r) =>
                r.milestoneId === where.milestoneId &&
                r.reminderType === where.reminderType,
            ) ?? null,
          ),
        ),
        create: jest.fn(({ data }) => {
          const row = { id: `rem-${created.length + 1}`, ...data };
          created.push(row);
          return Promise.resolve(row);
        }),
      },
    };

    const service = new RemindersService(mockPrisma);
    const first = await service.scanOverdueMilestones(new Date('2026-11-26T12:00:00Z'));
    const second = await service.scanOverdueMilestones(new Date('2026-11-26T15:00:00Z'));

    expect(first.createdCount).toBe(1);
    expect(first.reminders[0].reminderType).toBe(ReminderType.OVERDUE_FUNDING);
    expect(second.createdCount).toBe(0);
  });
});
