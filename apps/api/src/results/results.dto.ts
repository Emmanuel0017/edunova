import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';

export class ClassTermDto {
  @IsUUID()
  termId!: string;

  @IsUUID()
  classId!: string;
}

export class SheetDto extends ClassTermDto {
  @IsUUID()
  subjectId!: string;
}

export class ReturnSheetDto extends SheetDto {
  @IsString() @IsNotEmpty() @MaxLength(300)
  note!: string;
}

export class WithdrawDto extends ClassTermDto {
  @IsString() @IsNotEmpty() @MaxLength(300)
  note!: string;
}