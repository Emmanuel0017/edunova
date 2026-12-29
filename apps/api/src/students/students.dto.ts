import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayNotEmpty, IsArray, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID,
  MaxLength, ValidateIf, ValidateNested,
} from 'class-validator';

const SEXES = ['M', 'F'] as const;
const STATUSES = ['ACTIVE', 'TRANSFERRED', 'WITHDRAWN', 'GRADUATED'] as const;
// Skips validation only when the field is left out, so null is still rejected.
const Optional = () => ValidateIf((_, value) => value !== undefined);

export class NewStudentDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(30)
  admissionNumber?: string;
  
  @IsString() @IsNotEmpty() @MaxLength(60)
  firstName!: string;

  @IsString() @IsNotEmpty() @MaxLength(60)
  lastName!: string;

  @IsIn(SEXES)
  sex!: (typeof SEXES)[number];
}

export class EnrolmentDto {
  @IsUUID()
  academicYearId!: string;

  @IsUUID()
  classId!: string;
}

export class ImportStudentsDto extends EnrolmentDto {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => NewStudentDto)
  students!: NewStudentDto[];
}

export class UpdateStudentDto {
  @Optional() @IsString() @IsNotEmpty() @MaxLength(60)
  firstName?: string;

  @Optional() @IsString() @IsNotEmpty() @MaxLength(60)
  lastName?: string;

  @Optional() @IsIn(SEXES)
  sex?: (typeof SEXES)[number];

  @Optional() @IsIn(STATUSES)
  status?: (typeof STATUSES)[number];
}

export class ListStudentsDto {
  @IsOptional() @IsUUID()
  academicYearId?: string;

  @IsOptional() @IsUUID()
  classId?: string;
}