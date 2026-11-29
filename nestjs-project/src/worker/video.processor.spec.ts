import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { type Job, UnrecoverableError } from 'bullmq';
import { StorageService } from '../storage/storage.service';
import { VideoStatus } from '../videos/entities/video-status.enum';
import { Video } from '../videos/entities/video.entity';
import {
  InvalidVideoMediaError,
  MediaProbeService,
} from '../videos/media-probe.service';
import { type ProcessVideoJobPayload, VideoProcessor } from './video.processor';

describe('VideoProcessor (unit)', () => {
  let module: TestingModule;
  let processor: VideoProcessor;

  const mockVideoRepository = {
    findOneBy: jest.fn<Promise<Video | null>, [unknown]>(),
    save: jest.fn<Promise<Video>, [Video]>(),
    update: jest.fn<Promise<unknown>, [unknown, unknown]>(),
  };

  const mockStorageService = {
    presignGetObjectInternal: jest.fn<Promise<string>, [string]>(),
    buildThumbnailKey: jest.fn(
      (channelId: string, videoId: string) =>
        `thumbnails/${channelId}/${videoId}/thumb.jpg`,
    ),
    putObject: jest.fn<Promise<void>, [string, Buffer, string]>(),
  };

  const mockMediaProbeService = {
    probeVideo: jest.fn(),
    extractThumbnailJpeg: jest.fn<Promise<Buffer>, [string, number]>(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    module = await Test.createTestingModule({
      providers: [
        VideoProcessor,
        {
          provide: getRepositoryToken(Video),
          useValue: mockVideoRepository,
        },
        {
          provide: StorageService,
          useValue: mockStorageService,
        },
        {
          provide: MediaProbeService,
          useValue: mockMediaProbeService,
        },
      ],
    }).compile();

    processor = module.get(VideoProcessor);
  });

  afterEach(async () => {
    await module.close();
  });

  function makeJob(
    videoId: string,
    attemptsMade = 1,
    attempts = 3,
  ): Job<ProcessVideoJobPayload> {
    return {
      data: { videoId },
      attemptsMade,
      opts: { attempts },
    } as unknown as Job<ProcessVideoJobPayload>;
  }

  it('should probe metadata, upload JPEG thumbnail, and mark video ready', async () => {
    const video = {
      id: 'vid-1',
      channel_id: 'chan-1',
      storage_key: 'videos/chan-1/vid-1/source.mp4',
      status: VideoStatus.PROCESSING,
      duration_seconds: null,
      width: null,
      height: null,
      video_codec: null,
      thumbnail_key: null,
      error_reason: 'previous-err',
    } as Video;

    mockVideoRepository.findOneBy.mockResolvedValueOnce(video);
    mockStorageService.presignGetObjectInternal.mockResolvedValueOnce(
      'http://minio:9000/signed-get',
    );
    mockMediaProbeService.probeVideo.mockResolvedValueOnce({
      durationSeconds: 12,
      width: 1280,
      height: 720,
      videoCodec: 'h264',
    });
    const jpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    mockMediaProbeService.extractThumbnailJpeg.mockResolvedValueOnce(jpegBuf);
    mockStorageService.putObject.mockResolvedValueOnce();
    mockVideoRepository.save.mockImplementationOnce((entity) =>
      Promise.resolve(entity),
    );

    await processor.process(makeJob('vid-1'));

    expect(mockStorageService.putObject).toHaveBeenCalledWith(
      'thumbnails/chan-1/vid-1/thumb.jpg',
      jpegBuf,
      'image/jpeg',
    );
    expect(mockVideoRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        status: VideoStatus.READY,
        duration_seconds: 12,
        width: 1280,
        height: 720,
        video_codec: 'h264',
        thumbnail_key: 'thumbnails/chan-1/vid-1/thumb.jpg',
        error_reason: null,
      }),
    );
  });

  it('should be idempotent and skip processing when video is already ready', async () => {
    mockVideoRepository.findOneBy.mockResolvedValueOnce({
      id: 'vid-ready',
      status: VideoStatus.READY,
    } as Video);

    await processor.process(makeJob('vid-ready'));

    expect(mockMediaProbeService.probeVideo).not.toHaveBeenCalled();
    expect(mockVideoRepository.save).not.toHaveBeenCalled();
  });

  it('should throw UnrecoverableError on InvalidVideoMediaError and rethrow transient errors as-is', async () => {
    const video = {
      id: 'vid-bad',
      channel_id: 'chan-1',
      storage_key: 'videos/chan-1/vid-bad/source.mp4',
      status: VideoStatus.PROCESSING,
    } as Video;

    mockVideoRepository.findOneBy.mockResolvedValueOnce(video);
    mockStorageService.presignGetObjectInternal.mockResolvedValueOnce(
      'http://minio:9000/signed-get',
    );
    mockMediaProbeService.probeVideo.mockRejectedValueOnce(
      new InvalidVideoMediaError('moov atom not found'),
    );

    await expect(processor.process(makeJob('vid-bad'))).rejects.toBeInstanceOf(
      UnrecoverableError,
    );

    mockVideoRepository.findOneBy.mockResolvedValueOnce(video);
    mockStorageService.presignGetObjectInternal.mockResolvedValueOnce(
      'http://minio:9000/signed-get',
    );
    const transientErr = new Error('Transient ffprobe I/O failure: timeout');
    mockMediaProbeService.probeVideo.mockRejectedValueOnce(transientErr);

    let caught: unknown;
    try {
      await processor.process(makeJob('vid-bad'));
    } catch (err: unknown) {
      caught = err;
    }
    expect(caught).toBe(transientErr);
    expect(caught).not.toBeInstanceOf(UnrecoverableError);
  });

  it('should persist status = failed in onFailed only on terminal failure (UnrecoverableError or attempts exhausted)', async () => {
    mockVideoRepository.update.mockResolvedValue({});

    // Non-terminal transient retry (attempt 1 of 3)
    await processor.onFailed(
      makeJob('vid-1', 1, 3),
      new Error('Connection reset'),
    );
    expect(mockVideoRepository.update).not.toHaveBeenCalled();

    // Terminal via UnrecoverableError on attempt 1 of 3
    await processor.onFailed(
      makeJob('vid-1', 1, 3),
      new UnrecoverableError('Invalid media'),
    );
    expect(mockVideoRepository.update).toHaveBeenCalledWith(
      { id: 'vid-1' },
      {
        status: VideoStatus.FAILED,
        error_reason: 'Invalid media',
      },
    );

    mockVideoRepository.update.mockClear();

    // Terminal via exhausted attempts (attempt 3 of 3)
    await processor.onFailed(
      makeJob('vid-2', 3, 3),
      new Error('MinIO unreachable after 3 retries'),
    );
    expect(mockVideoRepository.update).toHaveBeenCalledWith(
      { id: 'vid-2' },
      {
        status: VideoStatus.FAILED,
        error_reason: 'MinIO unreachable after 3 retries',
      },
    );
  });
});
