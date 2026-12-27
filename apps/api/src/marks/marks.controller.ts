import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { AccessPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { RequirePermission } from '../auth/permissions.decorator';
import {
  CaWeightDto, CreateAssessmentDto, RegisterClassDto, SaveMarksDto, SettingsDto,
  SheetQueryDto, StudentSubjectsDto,
} from './marks.dto';
import { MarksService } from './marks.service';
import { RegistrationsService } from './registrations.service';

// Staff only. Which class and subject a teacher may touch is checked in the service.
const Staff = () => RequirePermission('academics:view');

@ApiBearerAuth()
@Controller()
export class MarksController {
  constructor(
    private readonly marks: MarksService,
    private readonly registrations: RegistrationsService,
  ) {}

  @Staff() @Get('settings')
  getSettings() {
    return this.registrations.getSettings();
  }

  @RequirePermission('academics:manage') @Put('settings') @HttpCode(204)
  saveSettings(@Body() dto: SettingsDto) {
    return this.registrations.saveSettings(dto);
  }

  @RequirePermission('students:manage') @Post('registrations/class') @HttpCode(200)
  registerClass(@Body() dto: RegisterClassDto) {
    return this.registrations.registerClass(dto);
  }

  @RequirePermission('students:manage') @Put('students/:id/subjects') @HttpCode(204)
  setStudentSubjects(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StudentSubjectsDto) {
    return this.registrations.setStudentSubjects(id, dto);
  }

  @RequirePermission('assessments:manage') @Put('terms/:id/ca-weight') @HttpCode(204)
  setCaWeight(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CaWeightDto) {
    return this.marks.setCaWeight(id, dto.caWeight);
  }

  @Staff() @Get('marksheets')
  marksheet(@Query() query: SheetQueryDto, @CurrentUser() user: AccessPayload) {
    return this.marks.marksheet(query, user);
  }

  @Staff() @Post('assessments')
  createAssessment(@Body() dto: CreateAssessmentDto, @CurrentUser() user: AccessPayload) {
    return this.marks.createAssessment(dto, user);
  }

  @Staff() @Delete('assessments/:id') @HttpCode(204)
  deleteAssessment(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AccessPayload) {
    return this.marks.deleteAssessment(id, user);
  }

  @Staff() @Put('assessments/:id/marks')
  saveMarks(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveMarksDto,
    @CurrentUser() user: AccessPayload,
  ) {
    return this.marks.saveMarks(id, dto, user);
  }
}