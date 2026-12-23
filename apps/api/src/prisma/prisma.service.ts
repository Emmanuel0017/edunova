import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../../prisma/src/generated/prisma/client';
// import { Prisma, PrismaClient } from '../generated/prisma/client';

export type Tx = Prisma.TransactionClient;
const make = (url: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly app: PrismaClient;       // srms_app: tenant data, always through withTenant
  readonly auth: PrismaClient;      // srms_auth: sign-in module only
  readonly platform: PrismaClient;  // srms_platform: platform module only

  constructor(config: ConfigService) {
    this.app = make(config.getOrThrow('DATABASE_URL'));
    this.auth = make(config.getOrThrow('AUTH_DATABASE_URL'));
    this.platform = make(config.getOrThrow('PLATFORM_DATABASE_URL'));
  }

  withTenant<T>(schoolId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.app.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.school_id', ${schoolId}, true)`;
      return fn(tx);
    });
  }

  async onModuleDestroy() {
    await Promise.all([this.app.$disconnect(), this.auth.$disconnect(), this.platform.$disconnect()]);
  }
}