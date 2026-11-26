import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MilestoneStatus, Role } from '@prisma/client';
import PDFDocument = require('pdfkit');
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class InvoicesService {
  constructor(private readonly prisma: PrismaService) {}

  async generateMilestoneReceiptPdf(
    milestoneId: string,
    user: { userId: string; role: Role },
  ): Promise<{ filename: string; buffer: Buffer }> {
    const milestone = await this.prisma.milestone.findUnique({
      where: { id: milestoneId },
      include: {
        contract: {
          include: {
            client: true,
            freelancer: true,
          },
        },
        paymentRecords: { orderBy: { createdAt: 'desc' } },
      },
    });

    if (!milestone) {
      throw new NotFoundException('Milestone not found');
    }

    if (
      user.role !== Role.ADMIN &&
      milestone.contract.clientId !== user.userId &&
      milestone.contract.freelancerId !== user.userId
    ) {
      throw new ForbiddenException('You do not have access to this receipt');
    }

    if (milestone.status === MilestoneStatus.DRAFT) {
      throw new BadRequestException(
        'Receipts are only available for funded, released, disputed, or refunded milestones',
      );
    }

    const ledgerTransactions = await this.prisma.ledgerTransaction.findMany({
      where: { referenceId: milestone.id },
      include: {
        entries: { include: { account: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    const feeCents = Math.round(
      (milestone.amountCents * milestone.contract.platformFeeBps) / 10000,
    );
    const netPayoutCents = milestone.amountCents - feeCents;
    const latestPayment = milestone.paymentRecords[0];

    const buffer = await this.renderPdfBuffer({
      receiptNumber: `ESC-${milestone.id.slice(0, 8).toUpperCase()}`,
      issuedAt: new Date().toISOString(),
      status: milestone.status,
      contractTitle: milestone.contract.title,
      milestoneTitle: milestone.title,
      milestoneDescription: milestone.description,
      clientName: milestone.contract.client.fullName,
      clientEmail: milestone.contract.client.email,
      freelancerName: milestone.contract.freelancer.fullName,
      freelancerEmail: milestone.contract.freelancer.email,
      grossCents: milestone.amountCents,
      feeBps: milestone.contract.platformFeeBps,
      feeCents,
      netPayoutCents,
      paymentMode: latestPayment?.mode ?? 'SIMULATOR',
      paymentIntentId: latestPayment?.externalIntentId ?? 'N/A',
      transferId: latestPayment?.externalTransferId ?? 'Pending Release',
      ledgerTransactions,
    });

    return {
      filename: `escrow-receipt-${milestone.id.slice(0, 8)}.pdf`,
      buffer,
    };
  }

  private renderPdfBuffer(data: {
    receiptNumber: string;
    issuedAt: string;
    status: string;
    contractTitle: string;
    milestoneTitle: string;
    milestoneDescription: string;
    clientName: string;
    clientEmail: string;
    freelancerName: string;
    freelancerEmail: string;
    grossCents: number;
    feeBps: number;
    feeCents: number;
    netPayoutCents: number;
    paymentMode: string;
    paymentIntentId: string;
    transferId: string;
    ledgerTransactions: Array<{
      id: string;
      referenceType: string;
      description: string;
      createdAt: Date;
      entries: Array<{
        direction: string;
        amountCents: number;
        account: { code: string };
      }>;
    }>;
  }): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 50, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const fmt = (cents: number) => `$${(cents / 100).toFixed(2)}`;

      // Header
      doc
        .fontSize(20)
        .fillColor('#0f172a')
        .text('MILESTONE ESCROW RECEIPT', { align: 'left' });
      doc
        .fontSize(10)
        .fillColor('#475569')
        .text(`Receipt #: ${data.receiptNumber}`)
        .text(`Issued At: ${data.issuedAt}`)
        .text(`Milestone Status: ${data.status}`)
        .moveDown();

      doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor('#cbd5e1').stroke();
      doc.moveDown();

      // Parties
      doc.fontSize(12).fillColor('#0f172a').text('Contract & Parties');
      doc
        .fontSize(10)
        .fillColor('#334155')
        .text(`Contract: ${data.contractTitle}`)
        .text(`Milestone: ${data.milestoneTitle}`)
        .text(`Description: ${data.milestoneDescription}`)
        .moveDown(0.5)
        .text(`Client (Payer): ${data.clientName} <${data.clientEmail}>`)
        .text(
          `Freelancer (Payee): ${data.freelancerName} <${data.freelancerEmail}>`,
        )
        .moveDown();

      // Financial Breakdown
      doc.fontSize(12).fillColor('#0f172a').text('Financial Breakdown');
      doc
        .fontSize(10)
        .fillColor('#334155')
        .text(`Gross Escrow Amount: ${fmt(data.grossCents)}`)
        .text(
          `Platform Fee (${(data.feeBps / 100).toFixed(2)}%): ${fmt(data.feeCents)}`,
        )
        .text(`Net Freelancer Payout: ${fmt(data.netPayoutCents)}`)
        .moveDown(0.5)
        .text(`Payment Gateway Mode: ${data.paymentMode}`)
        .text(`Payment Intent Ref: ${data.paymentIntentId}`)
        .text(`Payout Transfer Ref: ${data.transferId}`)
        .moveDown();

      // Ledger Audit Trail
      doc
        .fontSize(12)
        .fillColor('#0f172a')
        .text('Double-Entry Ledger Audit Trail');
      if (data.ledgerTransactions.length === 0) {
        doc.fontSize(10).fillColor('#64748b').text('No ledger entries recorded.');
      } else {
        for (const tx of data.ledgerTransactions) {
          doc
            .fontSize(10)
            .fillColor('#0f172a')
            .text(`[${tx.referenceType}] ${tx.description} (Tx: ${tx.id.slice(0, 8)})`);
          for (const entry of tx.entries) {
            doc
              .fontSize(9)
              .fillColor('#475569')
              .text(
                `   ${entry.direction.padEnd(6)} | ${entry.account.code.padEnd(18)} | ${fmt(entry.amountCents)}`,
              );
          }
          doc.moveDown(0.3);
        }
      }

      doc
        .moveDown()
        .fontSize(8)
        .fillColor('#94a3b8')
        .text(
          'Generated automatically by Freelancer Milestone Escrow & Automated Invoicing Platform. Every ledger transaction is ACID-verified to sum to $0.00.',
          { align: 'center' },
        );

      doc.end();
    });
  }
}
