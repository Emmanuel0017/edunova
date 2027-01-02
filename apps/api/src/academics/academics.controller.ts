import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { RequirePermission } from '../auth/permissions.decorator';
import { AcademicsService } from './academics.service';
import { AssignTeacherDto, CreateClassDto, CreateSubjectDto, CreateYearDto, FormTeacherDto } from './academics.dto';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AccessPayload } from '../auth/auth.types';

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

    @View() @Get('my-classes')
  myClasses(@CurrentUser() user: AccessPayload) {
    return this.academics.myClasses(user.sub);
  }

  @View() @Get('form-teachers')
  listFormTeachers(@Query('academicYearId', ParseUUIDPipe) academicYearId: string) {
    return this.academics.listFormTeachers(academicYearId);
  }

  @Manage() @Put('classes/:classId/form-teacher') @HttpCode(204)
  setFormTeacher(@Param('classId', ParseUUIDPipe) classId: string, @Body() dto: FormTeacherDto) {
    return this.academics.setFormTeacher(classId, dto);
  }

  @Manage() @Delete('classes/:classId/form-teacher') @HttpCode(204)
  removeFormTeacher(
    @Param('classId', ParseUUIDPipe) classId: string,
    @Query('academicYearId', ParseUUIDPipe) academicYearId: string,
  ) {
    return this.academics.removeFormTeacher(classId, academicYearId);
  }
}