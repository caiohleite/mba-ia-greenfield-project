export const VIDEO_PROCESSING_QUEUE = 'video-processing' as const;
export const VIDEO_PROCESS_JOB = 'process-video' as const;

export const ALLOWED_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
] as const;

export type AllowedVideoMimeType = (typeof ALLOWED_VIDEO_MIME_TYPES)[number];

export const VIDEO_MIME_EXTENSIONS: Record<AllowedVideoMimeType, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-matroska': 'mkv',
} as const;

export const SHORT_CODE_LENGTH = 11 as const;
export const SHORT_CODE_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-' as const;
export const MAX_SHORT_CODE_ATTEMPTS = 5 as const;

export const S3_MAX_PARTS = 10000 as const;
