import {
  Body, Controller, Get, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Patch, Post, Query,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { RequirePermission } from '../auth/permissions.decorator';
import { Public } from '../auth/public.decorator';
import { SchoolStatus } from '../generated/prisma/client';
import {
  ApproveDto, CreateSchoolDto, FeePaidDto, RegisterSchoolDto, RejectDto, UpdateSchoolDto,
} from './platform.dto';
import { PlatformService } from './platform.service';
import { SchoolService } from './school.service';

@Controller('public')
export class RegistrationController {
  constructor(private readonly platform: PlatformService) {}

  @Public() @Get('plans')
  plans() {
    return this.platform.plans();
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60 * 60_000 } })
  @Post('schools')
  register(@Body() dto: RegisterSchoolDto) {
    return this.platform.register(dto);
  }
}

@ApiBearerAuth()
@RequirePermission('platform:manage')
@Controller('platform/schools')
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get()
  list(@Query('status', new ParseEnumPipe(SchoolStatus, { optional: true })) status?: SchoolStatus) {
    return this.platform.list(status);
  }

  @Post()
  create(@Body() dto: CreateSchoolDto) {
    return this.platform.createByAdmin(dto);
  }

  @Post(':id/registration-fee') @HttpCode(204)
  recordFee(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FeePaidDto) {
    return this.platform.recordFee(id, dto.reference);
  }

  @Post(':id/approve') @HttpCode(204)
  approve(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ApproveDto) {
    return this.platform.approve(id, dto);
  }

  @Post(':id/reject') @HttpCode(204)
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectDto) {
    return this.platform.reject(id, dto.reason);
  }

  @Patch(':id') @HttpCode(204)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSchoolDto) {
    return this.platform.update(id, dto);
  }
}

@ApiBearerAuth()
@Controller('school')
export class SchoolController {
  constructor(private readonly school: SchoolService) {}

  @RequirePermission('school:manage') @Get('subscription')
  subscription() {
    return this.school.subscription();
  }
}