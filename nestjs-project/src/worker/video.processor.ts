import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type Job, UnrecoverableError } from 'bullmq';
import type { Repository } from 'typeorm';
import { StorageService } from '../storage/storage.service';
import { VideoStatus } from '../videos/entities/video-status.enum';
import { Video } from '../videos/entities/video.entity';
import {
  InvalidVideoMediaError,
  MediaProbeService,
} from '../videos/media-probe.service';
import { VIDEO_PROCESSING_QUEUE } from '../videos/videos.constants';

export interface ProcessVideoJobPayload {
  videoId: string;
}

@Processor(VIDEO_PROCESSING_QUEUE)
export class VideoProcessor extends WorkerHost {
  private readonly logger = new Logger(VideoProcessor.name);

  constructor(
    @InjectRepository(Video)
    private readonly videoRepository: Repository<Video>,
    private readonly storageService: StorageService,
    private readonly mediaProbeService: MediaProbeService,
  ) {
    super();
  }

  async process(job: Job<ProcessVideoJobPayload>): Promise<void> {
    const { videoId } = job.data;

    const video = await this.videoRepository.findOneBy({ id: videoId });
    if (!video) {
      throw new UnrecoverableError(`Video "${videoId}" does not exist`);
    }

    if (video.status === VideoStatus.READY) {
      return;
    }

    const presignedUrl = await this.storageService.presignGetObjectInternal(
      video.storage_key,
    );

    let metadata: Awaited<ReturnType<MediaProbeService['probeVideo']>>;
    let thumbnailJpeg: Buffer;

    try {
      metadata = await this.mediaProbeService.probeVideo(presignedUrl);
      thumbnailJpeg = await this.mediaProbeService.extractThumbnailJpeg(
        presignedUrl,
        metadata.durationSeconds,
      );
    } catch (error: unknown) {
      if (
        error instanceof InvalidVideoMediaError ||
        this.isNotFoundError(error)
      ) {
        const message =
          error instanceof Error ? error.message : 'Invalid video media';
        throw new UnrecoverableError(message);
      }
      throw error;
    }

    const thumbnailKey = this.storageService.buildThumbnailKey(
      video.channel_id,
      video.id,
    );
    await this.storageService.putObject(
      thumbnailKey,
      thumbnailJpeg,
      'image/jpeg',
    );

    video.duration_seconds = metadata.durationSeconds;
    video.width = metadata.width;
    video.height = metadata.height;
    video.video_codec = metadata.videoCodec;
    video.thumbnail_key = thumbnailKey;
    video.error_reason = null;
    video.status = VideoStatus.READY;

    await this.videoRepository.save(video);
  }

  @OnWorkerEvent('failed')
  async onFailed(
    job: Job<ProcessVideoJobPayload> | undefined,
    err: Error,
  ): Promise<void> {
    if (!job?.data?.videoId) {
      return;
    }

    const maxAttempts = job.opts.attempts ?? 1;
    const isTerminal =
      err instanceof UnrecoverableError || job.attemptsMade >= maxAttempts;

    if (!isTerminal) {
      this.logger.warn(
        `Transient error processing video ${job.data.videoId} (attempt ${job.attemptsMade}/${maxAttempts}): ${err.message}`,
      );
      return;
    }

    try {
      await this.videoRepository.update(
        { id: job.data.videoId },
        {
          status: VideoStatus.FAILED,
          error_reason: err.message || 'Video processing failed',
        },
      );
    } catch (updateErr: unknown) {
      this.logger.error(
        `Failed to persist failed status for video ${job.data.videoId}`,
        updateErr instanceof Error ? updateErr.stack : String(updateErr),
      );
    }
  }

  private isNotFoundError(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
      return false;
    }
    const candidate = error as {
      name?: string;
      $metadata?: { httpStatusCode?: number };
    };
    return (
      candidate.$metadata?.httpStatusCode === 404 ||
      candidate.name === 'NotFound' ||
      candidate.name === 'NoSuchKey'
    );
  }
}
