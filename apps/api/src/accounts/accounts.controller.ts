import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { RequirePermission } from '../auth/permissions.decorator';
import { ClassAccountsDto, GuardianDto, StudentAccountDto } from './accounts.dto';
import { AccountsService } from './accounts.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AccessPayload } from '../auth/auth.types';

const View = () => RequirePermission('students:view');
const Manage = () => RequirePermission('students:manage');

@ApiBearerAuth()
@Controller('students')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Manage() @Post('accounts') @HttpCode(200)
  classAccounts(@Body() dto: ClassAccountsDto) {
    return this.accounts.classAccounts(dto);
  }

  @Manage() @Post(':id/account')
  studentAccount(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StudentAccountDto) {
    return this.accounts.studentAccount(id, dto);
  }

  @Manage() @Post(':id/account/reset-password') @HttpCode(200)
  resetStudentPassword(@Param('id', ParseUUIDPipe) id: string) {
    return this.accounts.resetStudentPassword(id);
  }

  @View() @Get(':id/guardians')
  guardians(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AccessPayload) {
    return this.accounts.guardians(id, user);
  }

  @Manage() @Post(':id/guardians')
  addGuardian(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GuardianDto) {
    return this.accounts.addGuardian(id, dto);
  }

  @Manage() @Delete(':id/guardians/:guardianId') @HttpCode(204)
  removeGuardian(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('guardianId', ParseUUIDPipe) guardianId: string,
  ) {
    return this.accounts.removeGuardian(id, guardianId);
  }

  @Manage() @Post(':id/guardians/:guardianId/reset-password') @HttpCode(200)
  resetGuardianPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('guardianId', ParseUUIDPipe) guardianId: string,
  ) {
    return this.accounts.resetGuardianPassword(id, guardianId);
  }
}