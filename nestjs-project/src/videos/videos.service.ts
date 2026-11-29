import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import type { Readable } from 'node:stream';
import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import type { Repository } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { DomainException } from '../common/exceptions/domain.exception';
import videosConfig from '../config/videos.config';
import { StorageService } from '../storage/storage.service';
import type { CompleteUploadDto } from './dto/complete-upload.dto';
import type { InitiateUploadDto } from './dto/initiate-upload.dto';
import type { PresignedPartResponseDto } from './dto/presigned-part-response.dto';
import type {
  UploadPartUrlDto,
  UploadSessionResponseDto,
} from './dto/upload-session-response.dto';
import type {
  CompleteUploadResponseDto,
  VideoResponseDto,
} from './dto/video-response.dto';
import { VideoStatus } from './entities/video-status.enum';
import { Video } from './entities/video.entity';
import {
  ChannelNotFoundException,
  InvalidVideoStateException,
  MultipartCompletionFailedException,
  UnsupportedVideoMimeTypeException,
  VideoForbiddenException,
  VideoNotFoundException,
  VideoNotReadyException,
  VideoThumbnailNotFoundException,
  VideoTooLargeException,
} from './exceptions/video.exceptions';
import { parseByteRange } from './range-parser.util';
import { generateShortCode } from './short-code.util';
import {
  ALLOWED_VIDEO_MIME_TYPES,
  type AllowedVideoMimeType,
  MAX_SHORT_CODE_ATTEMPTS,
  S3_MAX_PARTS,
  VIDEO_MIME_EXTENSIONS,
  VIDEO_PROCESS_JOB,
  VIDEO_PROCESSING_QUEUE,
} from './videos.constants';

export interface VideoStreamResult {
  isPartial: boolean;
  stream: Readable;
  mimeType: string;
  contentLength: number;
  contentRange?: string;
  acceptRanges: string;
}

export interface VideoDownloadResult {
  stream: Readable;
  mimeType: string;
  contentLength: number;
  contentDisposition: string;
}

export interface ThumbnailStreamResult {
  stream: Readable;
  contentType: string;
  contentLength: number | undefined;
  cacheControl: string;
}

class InvalidPartNumberDomainException extends DomainException {
  constructor(partNumber: number, totalParts: number) {
    super(
      'VALIDATION_ERROR',
      400,
      `partNumber ${partNumber} exceeds totalParts (${totalParts}) for this upload`,
    );
  }
}

@Injectable()
export class VideosService {
  constructor(
    @InjectRepository(Video)
    private readonly videoRepository: Repository<Video>,
    @InjectRepository(Channel)
    private readonly channelRepository: Repository<Channel>,
    private readonly storageService: StorageService,
    @Inject(videosConfig.KEY)
    private readonly config: ConfigType<typeof videosConfig>,
    @InjectQueue(VIDEO_PROCESSING_QUEUE)
    private readonly videoQueue: Queue<{ videoId: string }>,
  ) {}

  async initiateUpload(
    userId: string,
    dto: InitiateUploadDto,
  ): Promise<UploadSessionResponseDto> {
    if (!this.isAllowedMimeType(dto.mimeType)) {
      throw new UnsupportedVideoMimeTypeException(dto.mimeType);
    }

    if (dto.sizeBytes > this.config.maxSizeBytes) {
      throw new VideoTooLargeException(this.config.maxSizeBytes);
    }

    const channel = await this.channelRepository.findOneBy({ user_id: userId });
    if (!channel) {
      throw new ChannelNotFoundException();
    }

    const title = this.resolveTitle(dto.title, dto.originalFilename);
    const videoId = randomUUID();
    const ext = VIDEO_MIME_EXTENSIONS[dto.mimeType];
    const storageKey = this.storageService.buildVideoKey(
      channel.id,
      videoId,
      ext,
    );

    const savedVideo = await this.insertDraftWithShortCodeRetry({
      id: videoId,
      channel_id: channel.id,
      title,
      original_filename: dto.originalFilename.trim(),
      mime_type: dto.mimeType,
      size_bytes: String(dto.sizeBytes),
      storage_key: storageKey,
      status: VideoStatus.DRAFT,
    });

    let uploadId: string;
    try {
      const multipart = await this.storageService.createMultipartUpload(
        storageKey,
        dto.mimeType,
      );
      uploadId = multipart.uploadId;
    } catch (error: unknown) {
      await this.videoRepository.delete({ id: savedVideo.id });
      throw error;
    }

    await this.videoRepository.update(
      { id: savedVideo.id },
      { upload_id: uploadId },
    );

    const { partSizeBytes, totalParts } = this.calculatePartLayout(
      dto.sizeBytes,
    );
    const expiresInSeconds = this.storageService.getPresignExpiresIn();

    const parts: UploadPartUrlDto[] = await Promise.all(
      Array.from({ length: totalParts }, async (_, index) => {
        const partNumber = index + 1;
        const uploadUrl = await this.storageService.presignUploadPart(
          storageKey,
          uploadId,
          partNumber,
          expiresInSeconds,
        );
        return { partNumber, uploadUrl };
      }),
    );

    return {
      videoId: savedVideo.id,
      shortCode: savedVideo.short_code,
      status: VideoStatus.DRAFT,
      uploadId,
      partSizeBytes,
      totalParts,
      expiresInSeconds,
      parts,
    };
  }

  async presignPart(
    userId: string,
    videoId: string,
    partNumber: number,
  ): Promise<PresignedPartResponseDto> {
    const video = await this.findVideoWithUploadState(videoId);
    if (!video) {
      throw new VideoNotFoundException(videoId);
    }

    if (video.channel.user_id !== userId) {
      throw new VideoForbiddenException();
    }

    if (video.status !== VideoStatus.DRAFT || !video.upload_id) {
      throw new InvalidVideoStateException(video.status);
    }

    const { totalParts } = this.calculatePartLayout(Number(video.size_bytes));
    if (partNumber < 1 || partNumber > totalParts) {
      throw new InvalidPartNumberDomainException(partNumber, totalParts);
    }

    const expiresInSeconds = this.storageService.getPresignExpiresIn();
    const uploadUrl = await this.storageService.presignUploadPart(
      video.storage_key,
      video.upload_id,
      partNumber,
      expiresInSeconds,
    );

    return {
      partNumber,
      uploadUrl,
      expiresInSeconds,
    };
  }

  async completeUpload(
    userId: string,
    videoId: string,
    dto: CompleteUploadDto,
  ): Promise<CompleteUploadResponseDto> {
    const video = await this.findVideoWithUploadState(videoId);
    if (!video) {
      throw new VideoNotFoundException(videoId);
    }

    if (video.channel.user_id !== userId) {
      throw new VideoForbiddenException();
    }

    if (video.status !== VideoStatus.DRAFT || !video.upload_id) {
      throw new InvalidVideoStateException(video.status);
    }

    try {
      await this.storageService.completeMultipartUpload(
        video.storage_key,
        video.upload_id,
        dto.parts,
      );
    } catch (error: unknown) {
      const reason =
        error instanceof Error
          ? error.message
          : 'Failed to complete multipart upload in storage';
      throw new MultipartCompletionFailedException(reason);
    }

    video.status = VideoStatus.PROCESSING;
    video.upload_id = null;
    const updated = await this.videoRepository.save(video);

    await this.videoQueue.add(
      VIDEO_PROCESS_JOB,
      { videoId: updated.id },
      {
        jobId: updated.id,
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
      },
    );

    return {
      id: updated.id,
      shortCode: updated.short_code,
      title: updated.title,
      status: updated.status,
      sizeBytes: Number(updated.size_bytes),
      mimeType: updated.mime_type,
      watchUrl: `/videos/${updated.short_code}`,
      streamUrl: `/videos/${updated.short_code}/stream`,
      downloadUrl: `/videos/${updated.short_code}/download`,
      thumbnailUrl: updated.thumbnail_key
        ? `/videos/${updated.short_code}/thumbnail`
        : null,
      createdAt: updated.created_at.toISOString(),
      updatedAt: updated.updated_at.toISOString(),
    };
  }

  async abortUpload(userId: string, videoId: string): Promise<void> {
    const video = await this.findVideoWithUploadState(videoId);
    if (!video) {
      throw new VideoNotFoundException(videoId);
    }

    if (video.channel.user_id !== userId) {
      throw new VideoForbiddenException();
    }

    if (video.status !== VideoStatus.DRAFT) {
      throw new InvalidVideoStateException(video.status);
    }

    if (video.upload_id) {
      await this.storageService.abortMultipartUpload(
        video.storage_key,
        video.upload_id,
      );
    }

    await this.videoRepository.delete({ id: video.id });
  }

  async findByShortCode(shortCode: string): Promise<VideoResponseDto> {
    const video = await this.videoRepository.findOneBy({
      short_code: shortCode,
    });
    if (!video) {
      throw new VideoNotFoundException(shortCode);
    }

    const isReady = video.status === VideoStatus.READY;
    return {
      id: video.id,
      channelId: video.channel_id,
      shortCode: video.short_code,
      title: video.title,
      status: video.status,
      originalFilename: video.original_filename,
      mimeType: video.mime_type,
      sizeBytes: Number(video.size_bytes),
      durationSeconds: video.duration_seconds,
      width: video.width,
      height: video.height,
      videoCodec: video.video_codec,
      watchUrl: `/videos/${video.short_code}`,
      streamUrl: isReady ? `/videos/${video.short_code}/stream` : null,
      downloadUrl: isReady ? `/videos/${video.short_code}/download` : null,
      thumbnailUrl:
        isReady && video.thumbnail_key
          ? `/videos/${video.short_code}/thumbnail`
          : null,
      createdAt: video.created_at.toISOString(),
      updatedAt: video.updated_at.toISOString(),
    };
  }

  async openVideoStream(
    shortCode: string,
    rangeHeader?: string,
  ): Promise<VideoStreamResult> {
    const video = await this.videoRepository.findOneBy({
      short_code: shortCode,
    });
    if (!video) {
      throw new VideoNotFoundException(shortCode);
    }

    if (video.status !== VideoStatus.READY) {
      throw new VideoNotReadyException(video.status);
    }

    const totalSize = Number(video.size_bytes);
    if (rangeHeader !== undefined && rangeHeader.trim() !== '') {
      const parsed = parseByteRange(rangeHeader, totalSize);
      const objectStream = await this.storageService.getObjectStream(
        video.storage_key,
        parsed.rangeHeader,
      );

      return {
        isPartial: true,
        stream: objectStream.stream,
        mimeType: video.mime_type,
        contentLength: parsed.contentLength,
        contentRange: parsed.contentRangeHeader,
        acceptRanges: 'bytes',
      };
    }

    const objectStream = await this.storageService.getObjectStream(
      video.storage_key,
    );
    return {
      isPartial: false,
      stream: objectStream.stream,
      mimeType: video.mime_type,
      contentLength: objectStream.contentLength ?? totalSize,
      acceptRanges: 'bytes',
    };
  }

  async openVideoDownload(shortCode: string): Promise<VideoDownloadResult> {
    const video = await this.videoRepository.findOneBy({
      short_code: shortCode,
    });
    if (!video) {
      throw new VideoNotFoundException(shortCode);
    }

    if (video.status !== VideoStatus.READY) {
      throw new VideoNotReadyException(video.status);
    }

    const objectStream = await this.storageService.getObjectStream(
      video.storage_key,
    );
    const safeFilename = this.sanitizeAttachmentFilename(
      video.original_filename,
    );

    return {
      stream: objectStream.stream,
      mimeType: video.mime_type,
      contentLength: objectStream.contentLength ?? Number(video.size_bytes),
      contentDisposition: `attachment; filename="${safeFilename}"`,
    };
  }

  async openThumbnailStream(shortCode: string): Promise<ThumbnailStreamResult> {
    const video = await this.videoRepository.findOneBy({
      short_code: shortCode,
    });
    if (!video) {
      throw new VideoNotFoundException(shortCode);
    }

    if (video.status !== VideoStatus.READY) {
      throw new VideoNotReadyException(video.status);
    }

    if (!video.thumbnail_key) {
      throw new VideoThumbnailNotFoundException();
    }

    const objectStream = await this.storageService.getObjectStream(
      video.thumbnail_key,
    );

    return {
      stream: objectStream.stream,
      contentType: objectStream.contentType ?? 'image/jpeg',
      contentLength: objectStream.contentLength,
      cacheControl: 'public, max-age=86400',
    };
  }

  private async findVideoWithUploadState(
    videoId: string,
  ): Promise<Video | null> {
    return this.videoRepository
      .createQueryBuilder('video')
      .addSelect('video.upload_id')
      .leftJoinAndSelect('video.channel', 'channel')
      .where('video.id = :id', { id: videoId })
      .getOne();
  }

  private async insertDraftWithShortCodeRetry(
    draft: Pick<
      Video,
      | 'id'
      | 'channel_id'
      | 'title'
      | 'original_filename'
      | 'mime_type'
      | 'size_bytes'
      | 'storage_key'
      | 'status'
    >,
  ): Promise<Video> {
    for (let attempt = 0; attempt < MAX_SHORT_CODE_ATTEMPTS; attempt++) {
      const entity = this.videoRepository.create({
        ...draft,
        short_code: generateShortCode(),
      });

      try {
        return await this.videoRepository.save(entity);
      } catch (error: unknown) {
        if (
          !this.isUniqueViolation(error) ||
          attempt === MAX_SHORT_CODE_ATTEMPTS - 1
        ) {
          throw error;
        }
      }
    }

    throw new Error('Exhausted short_code generation attempts');
  }

  private isAllowedMimeType(
    mimeType: string,
  ): mimeType is AllowedVideoMimeType {
    return (ALLOWED_VIDEO_MIME_TYPES as readonly string[]).includes(mimeType);
  }

  private resolveTitle(
    title: string | undefined,
    originalFilename: string,
  ): string {
    const trimmedTitle = title?.trim();
    if (trimmedTitle && trimmedTitle.length > 0) {
      return trimmedTitle.slice(0, 255);
    }

    const base = path.basename(originalFilename.trim());
    const parsed = path.parse(base);
    const derived = (parsed.name || base || 'Untitled').trim();
    return derived.slice(0, 255);
  }

  private calculatePartLayout(sizeBytes: number): {
    partSizeBytes: number;
    totalParts: number;
  } {
    const minPartSizeForLimit = Math.ceil(sizeBytes / S3_MAX_PARTS);
    const partSizeBytes = Math.max(
      this.config.multipartPartSizeBytes,
      minPartSizeForLimit,
    );
    const totalParts = Math.max(1, Math.ceil(sizeBytes / partSizeBytes));
    return { partSizeBytes, totalParts };
  }

  private sanitizeAttachmentFilename(filename: string): string {
    const base = path.basename(filename);
    const sanitized = base.replace(/[\r\n"\\]/g, '_').trim();
    return sanitized.length > 0 ? sanitized : 'video.mp4';
  }

  private isUniqueViolation(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
      return false;
    }
    const candidate = error as {
      code?: string;
      driverError?: { code?: string };
    };
    return (
      candidate.code === '23505' || candidate.driverError?.code === '23505'
    );
  }
}
