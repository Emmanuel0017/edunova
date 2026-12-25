import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RoleCode } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PERMISSION } from './permissions.decorator';
import type { AccessPayload } from './auth.types';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const needed = this.reflector.getAllAndOverride<string>(PERMISSION, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!needed) return true;

    const user: AccessPayload = context.switchToHttp().getRequest().user;
    const granted = await this.prisma.app.role.count({
      where: { code: { in: user.roles as RoleCode[] }, permissions: { has: needed } },
    });
    if (!granted) throw new ForbiddenException('You do not have permission to do this');
    return true;
  }
}