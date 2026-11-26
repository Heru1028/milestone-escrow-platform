import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CreateMilestoneInputDto {
  @ApiProperty({ example: 'Phase 1: API & Ledger Architecture' })
  @IsString()
  @MinLength(2)
  title: string;

  @ApiProperty({ example: 'Deliver NestJS service and PostgreSQL migrations.' })
  @IsString()
  description: string;

  @ApiProperty({ example: 150000, description: 'Amount in USD cents ($1,500 = 150000)' })
  @IsInt()
  @Min(100)
  amountCents: number;

  @ApiProperty({ example: '2026-12-15T00:00:00.000Z' })
  @IsDateString()
  dueDate: string;
}

export class CreateContractDto {
  @ApiProperty({ example: 'FinTech API Integration' })
  @IsString()
  @MinLength(3)
  title: string;

  @ApiProperty({ example: 'Build idempotent billing and escrow flows.' })
  @IsString()
  description: string;

  @ApiProperty({ description: 'UUID of the assigned freelancer' })
  @IsUUID()
  freelancerId: string;

  @ApiPropertyOptional({
    example: 1000,
    description: 'Platform fee in basis points (1000 = 10%)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3000)
  platformFeeBps?: number;

  @ApiPropertyOptional({ type: [CreateMilestoneInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateMilestoneInputDto)
  milestones?: CreateMilestoneInputDto[];
}
