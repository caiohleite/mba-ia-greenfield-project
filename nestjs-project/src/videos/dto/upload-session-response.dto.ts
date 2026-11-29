import { ApiProperty } from '@nestjs/swagger';
import { VideoStatus } from '../entities/video-status.enum';

export class UploadPartUrlDto {
  @ApiProperty({ example: 1 })
  partNumber: number;

  @ApiProperty({
    example:
      'http://minio:9000/streamtube/videos/chan/vid/source.mp4?uploadId=abc&partNumber=1',
  })
  uploadUrl: string;
}

export class UploadSessionResponseDto {
  @ApiProperty({
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  videoId: string;

  @ApiProperty({ example: 'dQw4w9WgXcQ' })
  shortCode: string;

  @ApiProperty({ enum: VideoStatus, example: VideoStatus.DRAFT })
  status: VideoStatus;

  @ApiProperty({ example: '2~multipart-upload-id' })
  uploadId: string;

  @ApiProperty({ example: 10485760 })
  partSizeBytes: number;

  @ApiProperty({ example: 3 })
  totalParts: number;

  @ApiProperty({ example: 3600 })
  expiresInSeconds: number;

  @ApiProperty({ type: [UploadPartUrlDto] })
  parts: UploadPartUrlDto[];
}
