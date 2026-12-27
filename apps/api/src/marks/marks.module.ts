import { Module } from '@nestjs/common';
import { MarksController } from './marks.controller';
import { MarksService } from './marks.service';
import { RegistrationsService } from './registrations.service';

@Module({
  controllers: [MarksController],
  providers: [MarksService, RegistrationsService],
  exports: [MarksService],
})
export class MarksModule {}
