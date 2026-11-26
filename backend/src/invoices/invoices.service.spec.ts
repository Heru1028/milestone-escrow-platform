import { MilestoneStatus, Role } from '@prisma/client';
import { InvoicesService } from './invoices.service';

describe('InvoicesService (PDFKit Receipt Generation)', () => {
  it('generates a valid PDF buffer starting with %PDF-', async () => {
    const mockPrisma: any = {
      milestone: {
        findUnique: jest.fn().mockResolvedValue({
          id: '12345678-aaaa-bbbb-cccc-1234567890ab',
          title: 'Phase 1 Backend',
          description: 'NestJS API + Double-Entry Ledger',
          amountCents: 150000,
          status: MilestoneStatus.RELEASED,
          contract: {
            title: 'Enterprise Escrow Build',
            clientId: 'client-1',
            freelancerId: 'freelancer-1',
            platformFeeBps: 1000,
            client: { fullName: 'Elena Vance', email: 'client@demo.com' },
            freelancer: { fullName: 'Herubey Acosta', email: 'freelancer@demo.com' },
          },
          paymentRecords: [
            {
              mode: 'SIMULATOR',
              externalIntentId: 'sim_pi_abc123',
              externalTransferId: 'sim_tr_xyz789',
            },
          ],
        }),
      },
      ledgerTransaction: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'tx-11112222',
            referenceType: 'MILESTONE_FUND',
            description: 'Funded into escrow',
            createdAt: new Date(),
            entries: [
              { direction: 'DEBIT', amountCents: 150000, account: { code: 'CLIENT_EXTERNAL' } },
              { direction: 'CREDIT', amountCents: 150000, account: { code: 'ESCROW_HOLD' } },
            ],
          },
        ]),
      },
    };

    const service = new InvoicesService(mockPrisma);
    const result = await service.generateMilestoneReceiptPdf(
      '12345678-aaaa-bbbb-cccc-1234567890ab',
      { userId: 'client-1', role: Role.CLIENT },
    );

    expect(result.filename).toBe('escrow-receipt-12345678.pdf');
    expect(result.buffer.length).toBeGreaterThan(500);
    expect(result.buffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');
  });
});
