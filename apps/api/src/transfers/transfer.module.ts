import { Module } from '@nestjs/common';
import { ResultsModule } from '../results/results.module';
import { TransfersController } from './transfers.controller';
import { TransfersService } from './transfers.service';

@Module({
  imports: [ResultsModule],
  controllers: [TransfersController],
  providers: [TransfersService],
})
export class TransfersModule {}