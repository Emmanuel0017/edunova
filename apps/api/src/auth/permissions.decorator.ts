import { SetMetadata } from '@nestjs/common';

export const PERMISSION = 'permission';
export const RequirePermission = (permission: string) => SetMetadata(PERMISSION, permission);