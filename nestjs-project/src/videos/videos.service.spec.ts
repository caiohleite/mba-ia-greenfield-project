import { getQueueToken } from '@nestjs/bullmq';
import type { ConfigType } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Channel } from '../channels/entities/channel.entity';
import videosConfig from '../config/videos.config';
import { StorageService } from '../storage/storage.service';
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
import { VIDEO_PROCESSING_QUEUE } from './videos.constants';
import { VideosService } from './videos.service';

describe('VideosService (unit)', () => {
  let module: TestingModule;
  let service: VideosService;

  const mockQueryBuilder = {
    addSelect: jest.fn().mockReturnThis(),
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getOne: jest.fn<Promise<Video | null>, []>(),
  };

  const mockVideoRepository = {
    create: jest.fn<Video, [Partial<Video>]>((dto) => ({
      id: dto.id ?? 'vid-1',
      channel_id: dto.channel_id ?? 'chan-1',
      short_code: dto.short_code ?? 'abc123XYZ_-',
      title: dto.title ?? 'Title',
      status: dto.status ?? VideoStatus.DRAFT,
      original_filename: dto.original_filename ?? 'video.mp4',
      mime_type: dto.mime_type ?? 'video/mp4',
      size_bytes: dto.size_bytes ?? '1024',
      storage_key: dto.storage_key ?? 'videos/chan-1/vid-1/source.mp4',
      upload_id: dto.upload_id ?? null,
      thumbnail_key: dto.thumbnail_key ?? null,
      duration_seconds: dto.duration_seconds ?? null,
      width: dto.width ?? null,
      height: dto.height ?? null,
      video_codec: dto.video_codec ?? null,
      error_reason: dto.error_reason ?? null,
      created_at: new Date('2026-11-28T22:00:00.000Z'),
      updated_at: new Date('2026-11-28T22:00:00.000Z'),
      channel: dto.channel as Channel,
    })),
    save: jest.fn<Promise<Video>, [Video]>(),
    update: jest.fn<Promise<unknown>, [unknown, unknown]>(),
    delete: jest.fn<Promise<unknown>, [unknown]>(),
    findOneBy: jest.fn<Promise<Video | null>, [unknown]>(),
    createQueryBuilder: jest.fn(() => mockQueryBuilder),
  };

  const mockChannelRepository = {
    findOneBy: jest.fn<Promise<Channel | null>, [unknown]>(),
  };

  const mockStorageService = {
    buildVideoKey: jest.fn(
      (channelId: string, videoId: string, ext: string) =>
        `videos/${channelId}/${videoId}/source.${ext}`,
    ),
    createMultipartUpload: jest.fn<
      Promise<{ uploadId: string }>,
      [string, string]
    >(),
    presignUploadPart: jest.fn<
      Promise<string>,
      [string, string, number, number?]
    >(),
    completeMultipartUpload: jest.fn<
      Promise<void>,
      [string, string, unknown]
    >(),
    abortMultipartUpload: jest.fn<Promise<void>, [string, string]>(),
    getObjectStream: jest.fn(),
    getPresignExpiresIn: jest.fn(() => 3600),
  };

  const mockQueue = {
    add: jest.fn<Promise<unknown>, [string, { videoId: string }, unknown]>(),
  };

  const testVideosCfg: ConfigType<typeof videosConfig> = {
    maxSizeBytes: 10737418240,
    multipartPartSizeBytes: 10485760,
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockQueryBuilder.addSelect.mockReturnThis();
    mockQueryBuilder.leftJoinAndSelect.mockReturnThis();
    mockQueryBuilder.where.mockReturnThis();

    module = await Test.createTestingModule({
      providers: [
        VideosService,
        {
          provide: getRepositoryToken(Video),
          useValue: mockVideoRepository,
        },
        {
          provide: getRepositoryToken(Channel),
          useValue: mockChannelRepository,
        },
        {
          provide: StorageService,
          useValue: mockStorageService,
        },
        {
          provide: videosConfig.KEY,
          useValue: testVideosCfg,
        },
        {
          provide: getQueueToken(VIDEO_PROCESSING_QUEUE),
          useValue: mockQueue,
        },
      ],
    }).compile();

    service = module.get(VideosService);
  });

  afterEach(async () => {
    await module.close();
  });

  it('should throw UnsupportedVideoMimeTypeException (415) without writing to DB for unsupported MIME', async () => {
    await expect(
      service.initiateUpload('user-1', {
        originalFilename: 'doc.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
      }),
    ).rejects.toBeInstanceOf(UnsupportedVideoMimeTypeException);

    expect(mockVideoRepository.save).not.toHaveBeenCalled();
  });

  it('should throw VideoTooLargeException (413) without writing to DB when sizeBytes exceeds 10 GiB', async () => {
    await expect(
      service.initiateUpload('user-1', {
        originalFilename: 'huge.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 10737418241,
      }),
    ).rejects.toBeInstanceOf(VideoTooLargeException);

    expect(mockVideoRepository.save).not.toHaveBeenCalled();
  });

  it('should throw ChannelNotFoundException (404) when user has no channel', async () => {
    mockChannelRepository.findOneBy.mockResolvedValueOnce(null);

    await expect(
      service.initiateUpload('user-no-chan', {
        originalFilename: 'clip.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1024,
      }),
    ).rejects.toBeInstanceOf(ChannelNotFoundException);
  });

  it('should retry short_code generation on PostgreSQL 23505 collision and succeed', async () => {
    mockChannelRepository.findOneBy.mockResolvedValueOnce({
      id: 'chan-1',
      user_id: 'user-1',
    } as Channel);

    const uniqueErr = Object.assign(new Error('duplicate key'), {
      code: '23505',
    });
    mockVideoRepository.save
      .mockRejectedValueOnce(uniqueErr)
      .mockImplementationOnce((video) => Promise.resolve(video));
    mockVideoRepository.update.mockResolvedValueOnce({});
    mockStorageService.createMultipartUpload.mockResolvedValueOnce({
      uploadId: 'upload-retry-ok',
    });
    mockStorageService.presignUploadPart.mockResolvedValue(
      'http://minio:9000/signed-part',
    );

    const result = await service.initiateUpload('user-1', {
      originalFilename: 'aula-01.mp4',
      mimeType: 'video/mp4',
      sizeBytes: 5 * 1024 * 1024,
    });

    expect(mockVideoRepository.save).toHaveBeenCalledTimes(2);
    expect(result.status).toBe(VideoStatus.DRAFT);
    expect(result.uploadId).toBe('upload-retry-ok');
    expect(result.shortCode).toMatch(/^[A-Za-z0-9_-]{11}$/);
  });

  it('should delete draft Video in compensation when StorageService.createMultipartUpload fails', async () => {
    mockChannelRepository.findOneBy.mockResolvedValueOnce({
      id: 'chan-1',
      user_id: 'user-1',
    } as Channel);

    mockVideoRepository.save.mockImplementationOnce((video) =>
      Promise.resolve(video),
    );
    mockVideoRepository.delete.mockResolvedValueOnce({});
    mockStorageService.createMultipartUpload.mockRejectedValueOnce(
      new Error('S3 unavailable'),
    );

    await expect(
      service.initiateUpload('user-1', {
        originalFilename: 'clip.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1024,
      }),
    ).rejects.toThrow('S3 unavailable');

    expect(mockVideoRepository.delete).toHaveBeenCalledTimes(1);
  });

  it('should enforce ownership (403) and draft state (409) on presignPart, completeUpload, and abortUpload', async () => {
    const draftOwnedByOther = mockVideoRepository.create({
      id: 'vid-1',
      status: VideoStatus.DRAFT,
      upload_id: 'up-1',
      channel: { id: 'chan-other', user_id: 'other-user' } as Channel,
    });

    mockQueryBuilder.getOne.mockResolvedValue(draftOwnedByOther);

    await expect(
      service.presignPart('attacker-user', 'vid-1', 1),
    ).rejects.toBeInstanceOf(VideoForbiddenException);
    await expect(
      service.completeUpload('attacker-user', 'vid-1', {
        parts: [{ partNumber: 1, etag: '"e1"' }],
      }),
    ).rejects.toBeInstanceOf(VideoForbiddenException);
    await expect(
      service.abortUpload('attacker-user', 'vid-1'),
    ).rejects.toBeInstanceOf(VideoForbiddenException);

    const readyOwnedByUser = mockVideoRepository.create({
      id: 'vid-2',
      status: VideoStatus.READY,
      upload_id: null,
      channel: { id: 'chan-1', user_id: 'owner-user' } as Channel,
    });
    mockQueryBuilder.getOne.mockResolvedValue(readyOwnedByUser);

    await expect(
      service.presignPart('owner-user', 'vid-2', 1),
    ).rejects.toBeInstanceOf(InvalidVideoStateException);
    await expect(
      service.completeUpload('owner-user', 'vid-2', {
        parts: [{ partNumber: 1, etag: '"e1"' }],
      }),
    ).rejects.toBeInstanceOf(InvalidVideoStateException);
    await expect(
      service.abortUpload('owner-user', 'vid-2'),
    ).rejects.toBeInstanceOf(InvalidVideoStateException);
  });

  it('should wrap S3 multipart completion errors into MultipartCompletionFailedException (400)', async () => {
    const draft = mockVideoRepository.create({
      id: 'vid-1',
      status: VideoStatus.DRAFT,
      upload_id: 'up-1',
      channel: { id: 'chan-1', user_id: 'owner-user' } as Channel,
    });
    mockQueryBuilder.getOne.mockResolvedValueOnce(draft);
    mockStorageService.completeMultipartUpload.mockRejectedValueOnce(
      new Error('InvalidPart'),
    );

    await expect(
      service.completeUpload('owner-user', 'vid-1', {
        parts: [{ partNumber: 1, etag: '"bad"' }],
      }),
    ).rejects.toBeInstanceOf(MultipartCompletionFailedException);
  });

  it('should enforce VIDEO_NOT_READY (409), VIDEO_NOT_FOUND (404), and VIDEO_THUMBNAIL_NOT_FOUND (404) on playback methods', async () => {
    mockVideoRepository.findOneBy.mockResolvedValueOnce(null);
    await expect(service.openVideoStream('missingCode')).rejects.toBeInstanceOf(
      VideoNotFoundException,
    );

    const processingVideo = mockVideoRepository.create({
      short_code: 'procCode123',
      status: VideoStatus.PROCESSING,
    });
    mockVideoRepository.findOneBy.mockResolvedValue(processingVideo);

    await expect(service.openVideoStream('procCode123')).rejects.toBeInstanceOf(
      VideoNotReadyException,
    );
    await expect(
      service.openVideoDownload('procCode123'),
    ).rejects.toBeInstanceOf(VideoNotReadyException);
    await expect(
      service.openThumbnailStream('procCode123'),
    ).rejects.toBeInstanceOf(VideoNotReadyException);

    const readyWithoutThumb = mockVideoRepository.create({
      short_code: 'noThumb1234',
      status: VideoStatus.READY,
      thumbnail_key: null,
    });
    mockVideoRepository.findOneBy.mockResolvedValueOnce(readyWithoutThumb);
    await expect(
      service.openThumbnailStream('noThumb1234'),
    ).rejects.toBeInstanceOf(VideoThumbnailNotFoundException);
  });
});
