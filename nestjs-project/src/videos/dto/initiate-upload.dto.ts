import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class InitiateUploadDto {
  /** Optional video title; defaults to originalFilename basename without extension. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(255)
  title?: string;

  /** Original client filename including extension (e.g. "aula-01.mp4"). */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  originalFilename: string;

  /** Container MIME type (validated against supported video containers in domain service). */
  @IsString()
  @IsNotEmpty()
  mimeType: string;

  /** File size in bytes (>= 1; up to 10 GiB = 10737418240 bytes enforced by domain service). */
  @IsInt()
  @Min(1)
  sizeBytes: number;
}
