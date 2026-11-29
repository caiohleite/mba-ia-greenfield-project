import { DomainException } from '../../common/exceptions/domain.exception';

export class ChannelNotFoundException extends DomainException {
  constructor() {
    super(
      'CHANNEL_NOT_FOUND',
      404,
      'Channel not found for the authenticated user',
    );
  }
}

export class VideoNotFoundException extends DomainException {
  constructor(identifier?: string) {
    super(
      'VIDEO_NOT_FOUND',
      404,
      identifier ? `Video not found: ${identifier}` : 'Video not found',
    );
  }
}

export class VideoThumbnailNotFoundException extends DomainException {
  constructor() {
    super(
      'VIDEO_THUMBNAIL_NOT_FOUND',
      404,
      'Thumbnail is not available for this video',
    );
  }
}

export class VideoForbiddenException extends DomainException {
  constructor() {
    super(
      'VIDEO_FORBIDDEN',
      403,
      'You do not have permission to manage this video',
    );
  }
}

export class InvalidVideoStateException extends DomainException {
  constructor(currentStatus: string, expectedStatus = 'draft') {
    super(
      'INVALID_VIDEO_STATE',
      409,
      `Video operation requires status "${expectedStatus}", but current status is "${currentStatus}"`,
    );
  }
}

export class VideoNotReadyException extends DomainException {
  constructor(currentStatus: string) {
    super(
      'VIDEO_NOT_READY',
      409,
      `Video is not ready for playback or download (current status: "${currentStatus}")`,
    );
  }
}

export class VideoTooLargeException extends DomainException {
  constructor(maxSizeBytes: number) {
    super(
      'VIDEO_TOO_LARGE',
      413,
      `Video size exceeds maximum allowed limit of ${maxSizeBytes} bytes`,
    );
  }
}

export class UnsupportedVideoMimeTypeException extends DomainException {
  constructor(mimeType: string) {
    super(
      'UNSUPPORTED_VIDEO_MIME_TYPE',
      415,
      `Unsupported video MIME type: "${mimeType}"`,
    );
  }
}

export class MultipartCompletionFailedException extends DomainException {
  constructor(reason = 'Failed to complete multipart upload in storage') {
    super('MULTIPART_COMPLETION_FAILED', 400, reason);
  }
}

export class VideoRangeNotSatisfiableException extends DomainException {
  constructor(public readonly sizeBytes: number) {
    super(
      'VIDEO_RANGE_NOT_SATISFIABLE',
      416,
      `Requested byte range is not satisfiable for video size ${sizeBytes} bytes`,
      { 'Content-Range': `bytes */${sizeBytes}` },
    );
  }
}

export { VideoTooLargeException as VideoPayloadTooLargeException };
