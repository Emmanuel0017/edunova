import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { AccessPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { RequirePermission } from '../auth/permissions.decorator';
import { EnrolmentDto, ImportStudentsDto, ListStudentsDto, UpdateStudentDto } from './students.dto';
import { StudentsService } from './students.service';

const View = () => RequirePermission('students:view');
const Manage = () => RequirePermission('students:manage');

@ApiBearerAuth()
@Controller('students')
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @View() @Get()
  list(@Query() query: ListStudentsDto, @CurrentUser() user: AccessPayload) {
    return this.students.list(query, user);
  }

  @Manage() @Post('import')
  import(@Body() dto: ImportStudentsDto) {
    return this.students.import(dto);
  }

  @Manage() @Patch(':id') @HttpCode(204)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStudentDto) {
    return this.students.update(id, dto);
  }

  @Manage() @Put(':id/enrolment') @HttpCode(204)
  enrol(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EnrolmentDto) {
    return this.students.enrol(id, dto);
  }
}