import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CreateContractDto } from './contracts.dto';
import { ContractsService } from './contracts.service';

@ApiTags('Contracts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('contracts')
export class ContractsController {
  constructor(private readonly contractsService: ContractsService) {}

  @Post()
  @Roles(Role.CLIENT)
  @ApiOperation({ summary: 'Create a new freelance contract with optional milestones' })
  create(@Req() req: any, @Body() dto: CreateContractDto) {
    return this.contractsService.create(req.user.userId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List contracts visible to the authenticated user' })
  findAll(@Req() req: any) {
    return this.contractsService.findAllForUser(req.user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get contract details with milestones' })
  findOne(@Param('id') id: string, @Req() req: any) {
    return this.contractsService.findOneForUser(id, req.user);
  }
}
