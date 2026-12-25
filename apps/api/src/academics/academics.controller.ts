import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { RequirePermission } from '../auth/permissions.decorator';
import { AcademicsService } from './academics.service';
import { AssignTeacherDto, CreateClassDto, CreateSubjectDto, CreateYearDto } from './academics.dto';

const View = () => RequirePermission('academics:view');
const Manage = () => RequirePermission('academics:manage');

@ApiBearerAuth()
@Controller('academics')
export class AcademicsController {
  constructor(private readonly academics: AcademicsService) {}

  @View() @Get('years')
  listYears() {
    return this.academics.listYears();
  }

  @Manage() @Post('years')
  createYear(@Body() dto: CreateYearDto) {
    return this.academics.createYear(dto);
  }

  @View() @Get('classes')
  listClasses() {
    return this.academics.listClasses();
  }

  @Manage() @Post('classes')
  createClass(@Body() dto: CreateClassDto) {
    return this.academics.createClass(dto);
  }

  @View() @Get('subjects')
  listSubjects() {
    return this.academics.listSubjects();
  }

  @Manage() @Post('subjects')
  createSubject(@Body() dto: CreateSubjectDto) {
    return this.academics.createSubject(dto);
  }

  @View() @Get('assignments')
  listAssignments(
    @Query('academicYearId', ParseUUIDPipe) academicYearId: string,
    @Query('classId', ParseUUIDPipe) classId: string,
  ) {
    return this.academics.listAssignments(academicYearId, classId);
  }

  @Manage() @Post('assignments')
  assignTeacher(@Body() dto: AssignTeacherDto) {
    return this.academics.assignTeacher(dto);
  }

  @Manage() @Delete('assignments/:id') @HttpCode(204)
  removeAssignment(@Param('id', ParseUUIDPipe) id: string) {
    return this.academics.removeAssignment(id);
  }
}