import { registerAs } from '@nestjs/config';

export default registerAs('videos', () => ({
  maxSizeBytes: parseInt(process.env.VIDEO_MAX_SIZE_BYTES ?? '10737418240', 10),
  multipartPartSizeBytes: parseInt(
    process.env.VIDEO_MULTIPART_PART_SIZE_BYTES ?? '10485760',
    10,
  ),
}));
