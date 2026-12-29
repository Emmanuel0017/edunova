import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { ClassTermDto } from '../results/results.dto';
import type { Format } from './table';

export class ExportStudentsDto {
  @IsOptional() @IsUUID()
  academicYearId?: string;

  @IsOptional() @IsUUID()
  classId?: string;

  @IsOptional() @IsIn(['xlsx', 'csv'])
  format?: Format;
}

export class ExportResultsDto extends ClassTermDto {
  @IsOptional() @IsIn(['xlsx', 'csv'])
  format?: Format;
}

/** Sent as form fields next to the file, so the flag arrives as text. */
export class ImportStudentsFileDto {
  @IsUUID()
  academicYearId!: string;

  @IsUUID()
  classId!: string;

  @IsOptional() @IsIn(['FIRST_LAST', 'LAST_FIRST'])
  nameOrder?: 'FIRST_LAST' | 'LAST_FIRST';

  // Needed to add students who have the same name as someone already registered.
  @IsOptional() @IsIn(['true', 'false'])
  allowSameNames?: 'true' | 'false';
}