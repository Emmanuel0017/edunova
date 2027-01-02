import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsInt, IsNotEmpty, IsString, IsUUID,
  Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class TermDto {
  @IsInt() @Min(1) @Max(3)
  number!: number;

  @Matches(DATE) @IsDateString({ strict: true })
  startDate!: string;

  @Matches(DATE) @IsDateString({ strict: true })
  endDate!: string;
}

export class CreateYearDto {
  @IsString() @IsNotEmpty() @MaxLength(20)
  name!: string;

  @Matches(DATE) @IsDateString({ strict: true })
  startDate!: string;

  @Matches(DATE) @IsDateString({ strict: true })
  endDate!: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => TermDto)
  terms!: TermDto[];
}

export class CreateClassDto {
  @IsInt() @Min(1) @Max(4)
  form!: number;

  @IsString() @IsNotEmpty() @MaxLength(20)
  name!: string;
}

export class CreateSubjectDto {
  @IsString() @IsNotEmpty() @MaxLength(10)
  code!: string;

  @IsString() @IsNotEmpty() @MaxLength(80)
  name!: string;
}

export class AssignTeacherDto {
  @IsUUID()
  academicYearId!: string;

  @IsUUID()
  classId!: string;

  @IsUUID()
  subjectId!: string;

  @IsUUID()
  schoolUserId!: string;
}

export class FormTeacherDto {
  @IsUUID()
  academicYearId!: string;

  @IsUUID()
  schoolUserId!: string;
}