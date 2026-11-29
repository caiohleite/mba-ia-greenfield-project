import { Type } from 'class-transformer';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

export class PresignPartParamsDto {
  /** Draft video UUID. */
  @IsUUID()
  id: string;

  /** 1-based multipart part number (1..10000). */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  partNumber: number;
}
