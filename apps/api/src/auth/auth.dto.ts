import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @IsString() @IsNotEmpty() @MaxLength(254)
  identifier!: string; // email, phone or username

  @IsString() @IsNotEmpty() @MaxLength(128)
  password!: string;

  @IsOptional() @IsString() @MaxLength(100)
  deviceId?: string;
}

export class SelectSchoolDto {
  @IsString() @IsNotEmpty()
  selectionToken!: string;

  @IsUUID()
  schoolId!: string;
}

export class RefreshDto {
  @IsString() @IsNotEmpty() @MaxLength(200)
  refreshToken!: string;
}

export class ChangePasswordDto {
  @IsString() @IsNotEmpty() @MaxLength(128)
  currentPassword!: string;

  @IsString() @MinLength(10) @MaxLength(128)
  newPassword!: string;
}