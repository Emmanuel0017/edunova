import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { ChangePasswordDto, LoginDto, RefreshDto, SelectSchoolDto } from './auth.dto';
import { CurrentUser } from './current-user.decorator';
import { Public } from './public.decorator';
import type { AccessPayload } from './auth.types';
import { normalizePhone } from './credentials';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // Counted per IP + account: a whole school often shares one public IP.
  @Public()
  @Throttle({
    default: {
      limit: 5,
      ttl: 60_000,
      getTracker: (req) => `${req.ip}:${normalizePhone(String(req.body?.identifier ?? '').toLowerCase())}`,
    },
  })
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Public()
  @Post('select-school')
  @HttpCode(200)
  selectSchool(@Body() dto: SelectSchoolDto) {
    return this.auth.selectSchool(dto);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Body() dto: RefreshDto) {
    return this.auth.logout(dto);
  }

  @ApiBearerAuth()
  @Get('me')
  async me(@CurrentUser() user: AccessPayload) {
    return { ...user, passwordReminder: await this.auth.passwordReminder(user.sub) };
  }

  @ApiBearerAuth()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('change-password')
  @HttpCode(204)
  changePassword(@CurrentUser() user: AccessPayload, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(user.sub, dto);
  }
}