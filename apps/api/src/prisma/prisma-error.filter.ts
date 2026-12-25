import { ArgumentsHost, Catch, ConflictException, BadRequestException, HttpException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '../generated/prisma/client';

/** Turns expected database errors into client errors instead of 500s. */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaErrorFilter extends BaseExceptionFilter {
  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const mapped: Record<string, HttpException> = {
      P2002: new ConflictException('That record already exists'),
      P2003: new BadRequestException('A referenced record does not exist'),
    };
    super.catch(mapped[error.code] ?? error, host);
  }
}