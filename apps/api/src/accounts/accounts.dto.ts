import { IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { Phone } from '../auth/credentials';

export const RELATIONSHIPS = ['MOTHER', 'FATHER', 'GUARDIAN'] as const;

export class StudentAccountDto {
  @IsOptional() @IsEmail() @MaxLength(254)
  email?: string;

  @IsOptional() @Phone()
  phone?: string;
}

/** A parent needs a phone number or an email to sign in with. */
export class GuardianDto extends StudentAccountDto {
  @IsString() @IsNotEmpty() @MaxLength(100)
  fullName!: string;

  @IsIn(RELATIONSHIPS)
  relationship!: (typeof RELATIONSHIPS)[number];
}

export class ClassAccountsDto {
  @IsUUID()
  academicYearId!: string;

  @IsUUID()
  classId!: string;
}