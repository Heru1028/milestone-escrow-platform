import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'client@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'Password123!' })
  @IsString()
  @MinLength(6)
  password: string;

  @ApiProperty({ example: 'Jane Doe' })
  @IsString()
  @MinLength(2)
  fullName: string;

  @ApiProperty({ enum: [Role.CLIENT, Role.FREELANCER], example: Role.CLIENT })
  @IsEnum(Role)
  role: Role;

  @ApiPropertyOptional({ example: 'acct_123456789' })
  @IsOptional()
  @IsString()
  stripeAccountId?: string;
}

export class LoginDto {
  @ApiProperty({ example: 'client@demo.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'Password123!' })
  @IsString()
  password: string;
}
