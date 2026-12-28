import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsInt, Max, Min } from 'class-validator';

export class GradingScaleDto {
  // Best grade first, e.g. JCE: [80, 65, 50, 40, 0]
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(9)
  @IsInt({ each: true }) @Min(0, { each: true }) @Max(100, { each: true })
  minimums!: number[];
}