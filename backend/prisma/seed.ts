import {
  PrismaClient,
  Role,
  LedgerAccountCode,
  LedgerAccountType,
  MilestoneStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const accounts: Array<{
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
      name: 'Platform Fee Revenue (10%)',
      type: LedgerAccountType.REVENUE,
    },
    {
      code: LedgerAccountCode.FREELANCER_PAYOUT,
      name: 'Freelancer Connected Payouts',
      type: LedgerAccountType.PAYOUT,
    },
  ];

  for (const acc of accounts) {
    await prisma.ledgerAccount.upsert({
      where: { code: acc.code },
      update: {},
      create: acc,
    });
  }

  const passwordHash = await bcrypt.hash('Password123!', 10);

  const client = await prisma.user.upsert({
    where: { email: 'client@demo.com' },
    update: {},
    create: {
      email: 'client@demo.com',
      passwordHash,
      fullName: 'Elena Vance (Acme Corp)',
      role: Role.CLIENT,
    },
  });

  const freelancer = await prisma.user.upsert({
    where: { email: 'freelancer@demo.com' },
    update: {},
    create: {
      email: 'freelancer@demo.com',
      passwordHash,
      fullName: 'Herubey Acosta (Senior Engineer)',
      role: Role.FREELANCER,
      stripeAccountId: 'acct_demo_freelancer_001',
    },
  });

  await prisma.user.upsert({
    where: { email: 'admin@demo.com' },
    update: {},
    create: {
      email: 'admin@demo.com',
      passwordHash,
      fullName: 'Escrow Mediator',
      role: Role.ADMIN,
    },
  });

  const existingContracts = await prisma.contract.count();
  if (existingContracts === 0) {
    const pastDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const futureDate1 = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const futureDate2 = new Date(Date.now() + 21 * 24 * 60 * 60 * 1000);

    await prisma.contract.create({
      data: {
        title: 'Enterprise SaaS Billing API & Angular Portal',
        description:
          'End-to-end architecture, NestJS payment microservices, and Angular executive dashboard.',
        clientId: client.id,
        freelancerId: freelancer.id,
        platformFeeBps: 1000,
        milestones: {
          create: [
            {
              title: 'Milestone 1: Architecture & Database Schema',
              description:
                'PostgreSQL schema, double-entry ledger design, and CI/CD pipeline.',
              amountCents: 150000,
              dueDate: pastDate,
              status: MilestoneStatus.DRAFT,
            },
            {
              title: 'Milestone 2: Payment & Escrow API',
              description:
                'Idempotent checkout endpoints, Stripe Connect integration, and PDF receipts.',
              amountCents: 250000,
              dueDate: futureDate1,
              status: MilestoneStatus.DRAFT,
            },
            {
              title: 'Milestone 3: Angular SaaS Dashboard & QA',
              description:
                'Dark-mode Angular 19 frontend, audit view, and full-stack verification.',
              amountCents: 200000,
              dueDate: futureDate2,
              status: MilestoneStatus.DRAFT,
            },
          ],
        },
      },
    });
  }

  console.log('Seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
