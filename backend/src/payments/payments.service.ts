import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentMode } from '@prisma/client';
import { randomBytes } from 'crypto';
import Stripe from 'stripe';

export interface ChargeResult {
  mode: PaymentMode;
  externalIntentId: string;
  status: string;
}

export interface TransferResult {
  mode: PaymentMode;
  externalTransferId: string;
  status: string;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly stripe: Stripe | null;
  private readonly mode: PaymentMode;

  constructor(private readonly configService: ConfigService) {
    const secretKey = this.configService.get<string>('STRIPE_SECRET_KEY')?.trim();
    const configuredMode = this.configService
      .get<string>('PAYMENT_MODE', 'SIMULATOR')
      .toUpperCase();

    if (configuredMode === 'STRIPE' && secretKey) {
      this.stripe = new Stripe(secretKey);
      this.mode = PaymentMode.STRIPE;
      this.logger.log('Payment Gateway initialized in STRIPE CONNECT mode');
    } else {
      this.stripe = null;
      this.mode = PaymentMode.SIMULATOR;
      this.logger.log('Payment Gateway initialized in DEV SIMULATOR mode');
    }
  }

  getMode(): PaymentMode {
    return this.mode;
  }

  async chargeMilestone(params: {
    milestoneId: string;
    contractId: string;
    amountCents: number;
    idempotencyKey?: string;
  }): Promise<ChargeResult> {
    if (this.mode === PaymentMode.STRIPE && this.stripe) {
      const intent = await this.stripe.paymentIntents.create(
        {
          amount: params.amountCents,
          currency: 'usd',
          confirm: true,
          payment_method: 'pm_card_visa',
          automatic_payment_methods: {
            enabled: true,
            allow_redirects: 'never',
          },
          transfer_group: `milestone_${params.milestoneId}`,
          metadata: {
            milestoneId: params.milestoneId,
            contractId: params.contractId,
          },
        },
        params.idempotencyKey
          ? { idempotencyKey: params.idempotencyKey }
          : undefined,
      );

      return {
        mode: PaymentMode.STRIPE,
        externalIntentId: intent.id,
        status: intent.status,
      };
    }

    // Dev Simulator Mode: instant zero-config escrow funding
    const simId = `sim_pi_${randomBytes(8).toString('hex')}`;
    return {
      mode: PaymentMode.SIMULATOR,
      externalIntentId: simId,
      status: 'succeeded',
    };
  }

  async transferToFreelancer(params: {
    milestoneId: string;
    amountCents: number;
    destinationStripeAccountId?: string | null;
  }): Promise<TransferResult> {
    if (
      this.mode === PaymentMode.STRIPE &&
      this.stripe &&
      params.destinationStripeAccountId
    ) {
      const transfer = await this.stripe.transfers.create({
        amount: params.amountCents,
        currency: 'usd',
        destination: params.destinationStripeAccountId,
        transfer_group: `milestone_${params.milestoneId}`,
        metadata: {
          milestoneId: params.milestoneId,
        },
      });

      return {
        mode: PaymentMode.STRIPE,
        externalTransferId: transfer.id,
        status: 'transferred',
      };
    }

    const simTransferId = `sim_tr_${randomBytes(8).toString('hex')}`;
    return {
      mode: PaymentMode.SIMULATOR,
      externalTransferId: simTransferId,
      status: 'transferred',
    };
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined) {
    const webhookSecret = this.configService
      .get<string>('STRIPE_WEBHOOK_SECRET')
      ?.trim();
    if (!this.stripe || !webhookSecret) {
      return {
        mode: PaymentMode.SIMULATOR,
        verified: false,
        message: 'Stripe webhook secret not configured; running in SIMULATOR mode',
      };
    }
    if (!signature) {
      throw new BadRequestException('Missing Stripe-Signature header');
    }
    const event = this.stripe.webhooks.constructEvent(
      rawBody,
      signature,
      webhookSecret,
    );
    return {
      mode: PaymentMode.STRIPE,
      verified: true,
      eventId: event.id,
      type: event.type,
    };
  }
}
