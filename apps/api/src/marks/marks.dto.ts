import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsNumber,
  IsUUID, Max, Min, ValidateIf, ValidateNested,
} from 'class-validator';

export class SettingsDto {
  @IsInt() @Min(1) @Max(5)
  subjectChoiceFromForm!: number;
}

export class CaWeightDto {
  @IsInt() @Min(0) @Max(100)
  caWeight!: number;
}

export class RegisterClassDto {
  @IsUUID()
  academicYearId!: string;

  @IsUUID()
  classId!: string;

  @IsArray() @ArrayNotEmpty() @ArrayUnique() @IsUUID(undefined, { each: true })
  subjectIds!: string[];
}

export class StudentSubjectsDto {
  @IsUUID()
  academicYearId!: string;

  // The full list: an empty one removes all of the student's registrations.
  @IsArray() @ArrayUnique() @ArrayMaxSize(30) @IsUUID(undefined, { each: true })
  subjectIds!: string[];
}

export class SheetQueryDto {
  @IsUUID()
  termId!: string;

  @IsUUID()
  classId!: string;

  @IsUUID()
  subjectId!: string;
}

export class CreateAssessmentDto extends SheetQueryDto {
  @IsIn(['CA', 'EXAM'])
  type!: 'CA' | 'EXAM';

  @IsInt() @Min(1) @Max(3)
  number!: number;

  @IsInt() @Min(1) @Max(100)
  maxScore!: number;
}

export class MarkEntryDto {
  @IsUUID()
  studentId!: string;

  // null together with absent=false clears the mark.
  @ValidateIf((_, v) => v !== null) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100)
  score!: number | null;

  @IsBoolean()
  absent!: boolean;

  // The version you last saw; 0 if the cell was empty.
  @IsInt() @Min(0)
  version!: number;
}

export class SaveMarksDto {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => MarkEntryDto)
  marks!: MarkEntryDto[];
}