import { Module } from '@nestjs/common';
import { PlatformController, RegistrationController, SchoolController } from './platform.controller';
import { PlatformService } from './platform.service';
import { SchoolService } from './school.service';

@Module({
  controllers: [RegistrationController, PlatformController, SchoolController],
  providers: [PlatformService, SchoolService],
})
export class PlatformModule {}