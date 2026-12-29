import { Body, Controller, Get, HttpCode, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes } from '@nestjs/swagger';
import type { AccessPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { RequirePermission } from '../auth/permissions.decorator';
import { ExportResultsDto, ExportStudentsDto, ImportStudentsFileDto } from './transfers.dto';
import { TransfersService, type Upload } from './transfers.service';

// Kept in memory and never written to disk.
const Spreadsheet = () => FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024, files: 1 } });

@ApiBearerAuth()
@Controller()
export class TransfersController {
  constructor(private readonly transfers: TransfersService) {}

  @RequirePermission('students:export') @Get('exports/students')
  exportStudents(@Query() query: ExportStudentsDto, @CurrentUser() user: AccessPayload) {
    return this.transfers.exportStudents(query, user);
  }

  @RequirePermission('results:export') @Get('exports/results')
  exportResults(@Query() query: ExportResultsDto, @CurrentUser() user: AccessPayload) {
    return this.transfers.exportResults(query, user);
  }

  @RequirePermission('students:manage') @Get('imports/students/template')
  template() {
    return this.transfers.template();
  }

  @RequirePermission('students:manage') @Post('imports/students/preview') @HttpCode(200)
  @ApiConsumes('multipart/form-data') @UseInterceptors(Spreadsheet())
  preview(@UploadedFile() file: Upload, @Body() dto: ImportStudentsFileDto) {
    return this.transfers.preview(file, dto);
  }

  @RequirePermission('students:manage') @Post('imports/students')
  @ApiConsumes('multipart/form-data') @UseInterceptors(Spreadsheet())
  importStudents(
    @UploadedFile() file: Upload,
    @Body() dto: ImportStudentsFileDto,
    @CurrentUser() user: AccessPayload,
  ) {
    return this.transfers.importStudents(file, dto, user);
  }

  @RequirePermission('school:manage') @Get('transfers')
  history() {
    return this.transfers.history();
  }
}