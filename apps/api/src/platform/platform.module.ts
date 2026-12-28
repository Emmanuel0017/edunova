import { Module } from '@nestjs/common';
import {
  PlatformController, PlatformUsersController, RegistrationController, SchoolController,
} from './platform.controller';
import { PlatformService } from './platform.service';
import { SchoolService } from './school.service';

@Module({
  controllers: [RegistrationController, PlatformController, PlatformUsersController, SchoolController],
  providers: [PlatformService, SchoolService],
})
export class PlatformModule {}