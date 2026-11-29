import { ApiProperty } from '@nestjs/swagger';
import { VideoStatus } from '../entities/video-status.enum';

export class CompleteUploadResponseDto {
  @ApiProperty({
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id: string;

  @ApiProperty({ example: 'dQw4w9WgXcQ' })
  shortCode: string;

  @ApiProperty({ example: 'Aula 01' })
  title: string;

  @ApiProperty({ enum: VideoStatus, example: VideoStatus.PROCESSING })
  status: VideoStatus;

  @ApiProperty({ example: 26214400 })
  sizeBytes: number;

  @ApiProperty({ example: 'video/mp4' })
  mimeType: string;

  @ApiProperty({ example: '/videos/dQw4w9WgXcQ' })
  watchUrl: string;

  @ApiProperty({ example: '/videos/dQw4w9WgXcQ/stream' })
  streamUrl: string;

  @ApiProperty({ example: '/videos/dQw4w9WgXcQ/download' })
  downloadUrl: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
  })
  thumbnailUrl: string | null;

  @ApiProperty({ format: 'date-time', example: '2026-11-28T22:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ format: 'date-time', example: '2026-11-28T22:01:00.000Z' })
  updatedAt: string;
}

export class VideoResponseDto {
  @ApiProperty({
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id: string;

  @ApiProperty({
    format: 'uuid',
    example: '660e8400-e29b-41d4-a716-446655440001',
  })
  channelId: string;

  @ApiProperty({ example: 'dQw4w9WgXcQ' })
  shortCode: string;

  @ApiProperty({ example: 'Aula 01' })
  title: string;

  @ApiProperty({ enum: VideoStatus, example: VideoStatus.READY })
  status: VideoStatus;

  @ApiProperty({ example: 'aula-01.mp4' })
  originalFilename: string;

  @ApiProperty({ example: 'video/mp4' })
  mimeType: string;

  @ApiProperty({ example: 26214400 })
  sizeBytes: number;

  @ApiProperty({ type: Number, nullable: true, example: 120 })
  durationSeconds: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 1920 })
  width: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 1080 })
  height: number | null;

  @ApiProperty({ type: String, nullable: true, example: 'h264' })
  videoCodec: string | null;

  @ApiProperty({ example: '/videos/dQw4w9WgXcQ' })
  watchUrl: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '/videos/dQw4w9WgXcQ/stream',
  })
  streamUrl: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '/videos/dQw4w9WgXcQ/download',
  })
  downloadUrl: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '/videos/dQw4w9WgXcQ/thumbnail',
  })
  thumbnailUrl: string | null;

  @ApiProperty({ format: 'date-time', example: '2026-11-28T22:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ format: 'date-time', example: '2026-11-28T22:02:00.000Z' })
  updatedAt: string;
}
