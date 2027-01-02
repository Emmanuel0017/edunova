import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { AccessPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { RequirePermission } from '../auth/permissions.decorator';
import { ClassTermDto, ReturnSheetDto, SheetDto, WithdrawDto } from './results.dto';
import { ResultsService } from './results.service';

const View = () => RequirePermission('results:view');
const Approve = () => RequirePermission('results:approve');
const Publish = () => RequirePermission('results:publish');

@ApiBearerAuth()
@Controller('results')
export class ResultsController {
  constructor(private readonly results: ResultsService) {}

  // Which classes a teacher may read is checked in the service.
  @View() @Get()
  published(@Query() query: ClassTermDto, @CurrentUser() user: AccessPayload) {
    return this.results.published(query, user);
  }

  @View() @Get('students/:studentId')
  studentReport(
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Query() query: ClassTermDto,
    @CurrentUser() user: AccessPayload,
  ) {
    return this.results.studentReport(studentId, query, user);
  }

  @View() @Get('progress')
  progress(@Query() query: ClassTermDto, @CurrentUser() user: AccessPayload) {
    return this.results.progress(query, user);
  }

  @Approve() @Get('history')
  history(@Query() query: SheetDto) {
    return this.results.history(query);
  }

  // Teachers may submit only what they teach: checked in the service.
  @View() @Post('sheets/submit') @HttpCode(204)
  submit(@Body() dto: SheetDto, @CurrentUser() user: AccessPayload) {
    return this.results.submit(dto, user);
  }

  @Approve() @Post('sheets/approve') @HttpCode(204)
  approve(@Body() dto: SheetDto, @CurrentUser() user: AccessPayload) {
    return this.results.approve(dto, user);
  }

  @Approve() @Post('sheets/return') @HttpCode(204)
  sendBack(@Body() dto: ReturnSheetDto, @CurrentUser() user: AccessPayload) {
    return this.results.sendBack(dto, user);
  }

  @Publish() @Post('publish') @HttpCode(200)
  publish(@Body() dto: ClassTermDto, @CurrentUser() user: AccessPayload) {
    return this.results.publish(dto, user);
  }

  @Publish() @Post('withdraw') @HttpCode(204)
  withdraw(@Body() dto: WithdrawDto, @CurrentUser() user: AccessPayload) {
    return this.results.withdraw(dto, user);
  }
}