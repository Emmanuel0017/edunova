import {
  IsBoolean, IsDateString, IsEmail, IsIn, IsNotEmpty, IsOptional, IsString,
  Matches, MaxLength,
} from 'class-validator';
import { Phone } from '../auth/credentials';

const PERIODS = ['TERM', 'YEAR'] as const;

/** A school and its first admin. */
export class NewSchoolDto {
  @IsString() @IsNotEmpty() @MaxLength(120)
  schoolName!: string;

  @IsString() @IsNotEmpty() @MaxLength(60)
  district!: string;

  @IsString() @IsNotEmpty() @MaxLength(100)
  adminName!: string;

  @IsOptional() @Matches(/^[a-zA-Z][a-zA-Z0-9._-]{2,29}$/)
  username?: string;

  @IsEmail() @MaxLength(254)
  email!: string;

  @Phone()
  phone!: string;

  @IsOptional() @IsIn(PERIODS)
  billingPeriod?: (typeof PERIODS)[number];
}

export class FeePaidDto {
  // Receipt, bank slip or mobile money transaction number.
  @IsString() @IsNotEmpty() @MaxLength(100)
  reference!: string;
}

export class ApproveDto {
  // For pilot schools.
  @IsOptional() @IsBoolean()
  waiveFee?: boolean;

  @IsOptional() @IsDateString()
  trialEndsAt?: string;
}

export class CreateSchoolDto extends NewSchoolDto {
  @IsOptional() @IsBoolean()
  waiveFee?: boolean;

  @IsOptional() @IsDateString()
  trialEndsAt?: string;
}

export class RejectDto {
  @IsString() @IsNotEmpty() @MaxLength(300)
  reason!: string;
}

export class UpdateSchoolDto {
  @IsOptional() @IsIn(['ACTIVE', 'SUSPENDED'])
  status?: 'ACTIVE' | 'SUSPENDED';

  @IsOptional() @IsIn(['TRIAL', 'STANDARD', 'PREMIUM'])
  plan?: 'TRIAL' | 'STANDARD' | 'PREMIUM';

  @IsOptional() @IsIn(PERIODS)
  billingPeriod?: (typeof PERIODS)[number];
}

export class ResetPasswordDto {
  @IsString() @IsNotEmpty() @MaxLength(254)
  identifier!: string; // email, phone or username
}