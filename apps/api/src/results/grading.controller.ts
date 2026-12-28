import { Body, Controller, Get, HttpCode, Param, ParseEnumPipe, Put } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { RequirePermission } from '../auth/permissions.decorator';
import type { Level } from './grading';
import { GradingScaleDto } from './grading.dto';
import { GradingService } from './grading.service';

@ApiBearerAuth()
@Controller('grading')
export class GradingController {
  constructor(private readonly grading: GradingService) {}

  @RequirePermission('results:view') @Get()
  list() {
    return this.grading.list();
  }

  @RequirePermission('assessments:manage') @Put(':level') @HttpCode(204)
  save(
    @Param('level', new ParseEnumPipe({ JCE: 'JCE', MSCE: 'MSCE' })) level: Level,
    @Body() dto: GradingScaleDto,
  ) {
    return this.grading.save(level, dto.minimums);
  }
}