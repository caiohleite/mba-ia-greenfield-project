import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class CompleteUploadPartDto {
  /** 1-based S3 multipart part number (1..10000). */
  @IsInt()
  @Min(1)
  @Max(10000)
  partNumber: number;

  /** ETag header returned by S3/MinIO when the part PUT succeeded. */
  @IsString()
  @IsNotEmpty()
  etag: string;
}

export class CompleteUploadDto {
  /** Uploaded multipart parts with their ETags. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10000)
  @ArrayUnique((part: CompleteUploadPartDto) => part.partNumber)
  @ValidateNested({ each: true })
  @Type(() => CompleteUploadPartDto)
  parts: CompleteUploadPartDto[];
}
