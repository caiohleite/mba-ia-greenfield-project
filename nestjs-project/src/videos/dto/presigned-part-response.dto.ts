import { ApiProperty } from '@nestjs/swagger';

export class PresignedPartResponseDto {
  @ApiProperty({ example: 1 })
  partNumber: number;

  @ApiProperty({
    example:
      'http://minio:9000/streamtube/videos/chan/vid/source.mp4?uploadId=abc&partNumber=1',
  })
  uploadUrl: string;

  @ApiProperty({ example: 3600 })
  expiresInSeconds: number;
}
