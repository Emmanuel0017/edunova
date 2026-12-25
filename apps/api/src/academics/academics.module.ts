import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { PrismaErrorFilter } from '../prisma/prisma-error.filter';
import { AcademicsController } from './academics.controller';
import { AcademicsService } from './academics.service';

@Module({
  controllers: [AcademicsController],
  providers: [AcademicsService, { provide: APP_FILTER, useClass: PrismaErrorFilter }],
})
export class AcademicsModule {}