import { Module } from '@nestjs/common';
import { MarksModule } from '../marks/marks.module';
import { ResultsController } from './results.controller';
import { ResultsService } from './results.service';

@Module({ imports: [MarksModule], controllers: [ResultsController], providers: [ResultsService] })
export class ResultsModule {}