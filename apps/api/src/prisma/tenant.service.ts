import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { PrismaService, Tx } from './prisma.service';

@Injectable()
export class TenantService {
  constructor(private readonly prisma: PrismaService, private readonly cls: ClsService) {}

  run<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    const schoolId = this.cls.get<string>('schoolId');
    if (!schoolId) throw new UnauthorizedException('Tenant context missing');
    return this.prisma.withTenant(schoolId, fn);
  }
}