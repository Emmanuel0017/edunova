import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { AccessPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { RequirePermission } from '../auth/permissions.decorator';
import { CreateUserDto, UpdateUserDto } from './users.dto';
import { UsersService } from './users.service';

@ApiBearerAuth()
@RequirePermission('users:manage')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list() {
    return this.users.list();
  }

  @Post()
  create(@Body() dto: CreateUserDto) {
    return this.users.create(dto);
  }

  @Patch(':memberId')
  @HttpCode(204)
  update(
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() actor: AccessPayload,
  ) {
    return this.users.update(memberId, dto, actor);
  }

  @Post(':memberId/reset-password')
  @HttpCode(200)
  resetPassword(@Param('memberId', ParseUUIDPipe) memberId: string) {
    return this.users.resetPassword(memberId);
  }
}