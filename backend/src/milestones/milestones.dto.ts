import { ApiProperty } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class AddMilestoneDto {
  @ApiProperty({ example: 'Phase 2: Integration Testing' })
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiProperty({ example: 'End-to-end test suite and deployment guide' })
  @IsString()
  @IsNotEmpty()
  description: string;

  @ApiProperty({ example: 75000 })
  @IsInt()
  @Min(100)
  amountCents: number;

  @ApiProperty({ example: '2026-12-20T00:00:00.000Z' })
  @IsDateString()
  dueDate: string;
}

export class SubmitDeliverableDto {
  @ApiProperty({ example: 'PR #42 merged, staging verified, documentation attached.' })
  @IsString()
  @IsNotEmpty()
  deliverableNote: string;
}

export class OpenDisputeDto {
  @ApiProperty({ example: 'Deliverable missing unit test coverage on webhook handler.' })
  @IsString()
  @IsNotEmpty()
  reason: string;
}

export enum DisputeResolutionType {
  REFUND_CLIENT = 'REFUND_CLIENT',
  RELEASE_FREELANCER = 'RELEASE_FREELANCER',
  SPLIT = 'SPLIT',
}

export class ResolveDisputeDto {
  @ApiProperty({ enum: DisputeResolutionType })
  @IsEnum(DisputeResolutionType)
  resolution: DisputeResolutionType;

  @ApiProperty({
    required: false,
    example: 50,
    description: 'Percentage (1-99) refunded to client when resolution is SPLIT',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(99)
  clientRefundPercent?: number;

  @ApiProperty({ required: false, example: 'Resolved via 50/50 mediation agreement.' })
  @IsOptional()
  @IsString()
  mediatorNote?: string;
}
