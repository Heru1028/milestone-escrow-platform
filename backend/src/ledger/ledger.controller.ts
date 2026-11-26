import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LedgerService } from './ledger.service';

@ApiTags('Double-Entry Ledger')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('ledger')
export class LedgerController {
  constructor(private readonly ledgerService: LedgerService) {}

  @Get('audit')
  @ApiOperation({
    summary:
      'Get double-entry ledger account balances, transaction journal, and zero-sum audit proof',
  })
  getAuditReport() {
    return this.ledgerService.getAuditReport();
  }
}
