import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { AccessPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { PortalService } from './portal.service';

// Signed in is enough: the service only returns students linked to the caller.
@ApiBearerAuth()
@Controller('me/students')
export class PortalController {
  constructor(private readonly portal: PortalService) {}

  @Get()
  students(@CurrentUser() user: AccessPayload) {
    return this.portal.students(user.sub);
  }

  @Get(':studentId/results')
  results(@CurrentUser() user: AccessPayload, @Param('studentId', ParseUUIDPipe) studentId: string) {
    return this.portal.results(user.sub, studentId);
  }
}