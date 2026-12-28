import {
  IsBoolean, IsDateString, IsEmail, IsIn, IsNotEmpty, IsOptional, IsString,
  Matches, MaxLength, MinLength,
} from 'class-validator';

const PERIODS = ['TERM', 'YEAR'] as const;

/** A school and its first admin. */
export class NewSchoolDto {
  @IsString() @IsNotEmpty() @MaxLength(120)
  schoolName!: string;

  @IsString() @IsNotEmpty() @MaxLength(60)
  district!: string;

  @IsString() @IsNotEmpty() @MaxLength(100)
  adminName!: string;

  @Matches(/^[a-zA-Z][a-zA-Z0-9._-]{2,29}$/)
  username!: string;

  @IsEmail() @MaxLength(254)
  email!: string;

  @Matches(/^\+?\d{9,15}$/)
  phone!: string;

  @IsOptional() @IsIn(PERIODS)
  billingPeriod?: (typeof PERIODS)[number];
}

export class RegisterSchoolDto extends NewSchoolDto {
  @IsString() @MinLength(10) @MaxLength(128)
  password!: string;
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