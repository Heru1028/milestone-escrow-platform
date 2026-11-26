import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RemindersService } from './reminders.service';

@ApiTags('Reminders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('reminders')
export class RemindersController {
  constructor(private readonly remindersService: RemindersService) {}

  @Get()
  @ApiOperation({ summary: 'List automated overdue milestone payment reminders' })
  list() {
    return this.remindersService.listReminders();
  }

  @Post('scan')
  @ApiOperation({ summary: 'Manually trigger the overdue milestone reminder scan (demo helper)' })
  triggerScan() {
    return this.remindersService.scanOverdueMilestones();
  }
}
