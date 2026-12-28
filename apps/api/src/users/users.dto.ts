import {
  ArrayNotEmpty, ArrayUnique, IsArray, IsEmail, IsIn, IsNotEmpty, IsOptional, IsString,
  Matches, MaxLength,
} from 'class-validator';
import { Phone } from '../auth/credentials';

// Students and parents get their own flow later.
export const STAFF_ROLES = ['SCHOOL_ADMIN', 'HEAD_TEACHER', 'EXAM_OFFICER', 'TEACHER'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export class CreateUserDto {
  @IsString() @IsNotEmpty() @MaxLength(100)
  fullName!: string;

  // Starts with a letter and has no "@", so it can never clash with a phone or email.
  @IsOptional() @Matches(/^[a-zA-Z][a-zA-Z0-9._-]{2,29}$/)
  username?: string;

  @IsOptional() @IsEmail() @MaxLength(254)
  email?: string;

  @IsOptional() @Phone()
  phone?: string;

  @IsArray() @ArrayNotEmpty() @ArrayUnique() @IsIn(STAFF_ROLES, { each: true })
  roles!: StaffRole[];
}

export class UpdateUserDto {
  @IsOptional() @IsIn(['ACTIVE', 'SUSPENDED', 'ENDED'])
  status?: 'ACTIVE' | 'SUSPENDED' | 'ENDED';

  @IsOptional() @IsArray() @ArrayNotEmpty() @ArrayUnique() @IsIn(STAFF_ROLES, { each: true })
  roles?: StaffRole[];
}