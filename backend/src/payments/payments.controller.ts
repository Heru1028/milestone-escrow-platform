import { Controller, Get, Headers, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaymentsService } from './payments.service';

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('mode')
  @ApiOperation({ summary: 'Get active payment gateway mode (SIMULATOR or STRIPE)' })
  getMode() {
    return { mode: this.paymentsService.getMode() };
  }

  @Post('webhooks/stripe')
  @ApiOperation({ summary: 'Receive and verify Stripe Connect webhooks' })
  handleStripeWebhook(
    @Req() req: any,
    @Headers('stripe-signature') signature?: string,
  ) {
    const rawBody = Buffer.isBuffer(req.rawBody)
      ? req.rawBody
      : Buffer.from(JSON.stringify(req.body ?? {}));
    return this.paymentsService.verifyWebhookSignature(rawBody, signature);
  }
}
