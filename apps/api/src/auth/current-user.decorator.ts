import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AccessPayload } from './auth.types';

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AccessPayload => ctx.switchToHttp().getRequest().user,
);