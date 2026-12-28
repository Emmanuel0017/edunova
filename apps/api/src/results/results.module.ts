import { Module } from '@nestjs/common';
import { MarksModule } from '../marks/marks.module';
import { GradingController } from './grading.controller';
import { GradingService } from './grading.service';
import { ResultsController } from './results.controller';
import { ResultsService } from './results.service';

@Module({
  imports: [MarksModule],
  controllers: [ResultsController, GradingController],
  providers: [ResultsService, GradingService],
})
export class ResultsModule {}