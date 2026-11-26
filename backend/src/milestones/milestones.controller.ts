import {
  Body,
  Controller,
  Headers,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  AddMilestoneDto,
  OpenDisputeDto,
  ResolveDisputeDto,
  SubmitDeliverableDto,
} from './milestones.dto';
import { MilestonesService } from './milestones.service';

@ApiTags('Milestones')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class MilestonesController {
  constructor(private readonly milestonesService: MilestonesService) {}

  @Post('contracts/:contractId/milestones')
  @Roles(Role.CLIENT)
  @ApiOperation({ summary: 'Add a new milestone to an existing contract' })
  addMilestone(
    @Param('contractId') contractId: string,
    @Req() req: any,
    @Body() dto: AddMilestoneDto,
  ) {
    return this.milestonesService.addMilestone(contractId, req.user.userId, dto);
  }

  @Post('milestones/:id/fund')
  @Roles(Role.CLIENT)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Unique client-generated key to prevent duplicate charges on retries',
  })
  @ApiOperation({ summary: 'Idempotently fund a DRAFT milestone into escrow' })
  fund(
    @Param('id') id: string,
    @Req() req: any,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.milestonesService.fundMilestone(id, req.user.userId, idempotencyKey);
  }

  @Post('milestones/:id/submit')
  @Roles(Role.FREELANCER)
  @ApiOperation({ summary: 'Submit completed work for a FUNDED milestone' })
  submit(
    @Param('id') id: string,
    @Req() req: any,
    @Body() dto: SubmitDeliverableDto,
  ) {
    return this.milestonesService.submitDeliverable(id, req.user.userId, dto);
  }

  @Post('milestones/:id/release')
  @Roles(Role.CLIENT)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Unique key to prevent duplicate escrow payout releases',
  })
  @ApiOperation({ summary: 'Approve milestone and release payout from escrow (with platform fee split)' })
  release(
    @Param('id') id: string,
    @Req() req: any,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.milestonesService.releaseMilestone(
      id,
      req.user.userId,
      idempotencyKey,
    );
  }

  @Post('milestones/:id/dispute')
  @Roles(Role.CLIENT, Role.FREELANCER, Role.ADMIN)
  @ApiOperation({ summary: 'Place a FUNDED or SUBMITTED milestone into DISPUTED hold' })
  openDispute(
    @Param('id') id: string,
    @Req() req: any,
    @Body() dto: OpenDisputeDto,
  ) {
    return this.milestonesService.openDispute(id, req.user, dto);
  }

  @Post('milestones/:id/resolve')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Resolve a DISPUTED milestone (Refund, Release, or Split)' })
  resolveDispute(@Param('id') id: string, @Body() dto: ResolveDisputeDto) {
    return this.milestonesService.resolveDispute(id, dto);
  }
}
