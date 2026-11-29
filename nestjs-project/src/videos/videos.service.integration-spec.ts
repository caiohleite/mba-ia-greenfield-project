import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { ConfigModule, type ConfigType } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { DataSource, type Repository } from 'typeorm';
import { RefreshToken } from '../auth/entities/refresh-token.entity';
import { VerificationToken } from '../auth/entities/verification-token.entity';
import { Channel } from '../channels/entities/channel.entity';
import queueConfig from '../config/queue.config';
import storageConfig from '../config/storage.config';
import videosConfig from '../config/videos.config';
import { StorageService } from '../storage/storage.service';
import {
  cleanAllTables,
  createTestDataSource,
} from '../test/create-test-data-source';
import { User } from '../users/entities/user.entity';
import { VideoStatus } from './entities/video-status.enum';
import { Video } from './entities/video.entity';
import { VIDEO_PROCESS_JOB, VIDEO_PROCESSING_QUEUE } from './videos.constants';
import { VideosModule } from './videos.module';
import { VideosService } from './videos.service';

const ALL_ENTITIES = [User, Channel, RefreshToken, VerificationToken, Video];

describe('VideosService (integration — PostgreSQL + MinIO + Redis)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let videosService: VideosService;
  let storageService: StorageService;
  let videoQueue: Queue<{ videoId: string }>;
  let userRepository: Repository<User>;
  let channelRepository: Repository<Channel>;
  let videoRepository: Repository<Video>;
  const createdStorageKeys: string[] = [];

  beforeAll(async () => {
    const testDs = createTestDataSource(ALL_ENTITIES);

    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          load: [storageConfig, queueConfig, videosConfig],
        }),
        TypeOrmModule.forRoot(testDs.options),
        BullModule.forRootAsync({
          imports: [ConfigModule],
          inject: [queueConfig.KEY],
          useFactory: (cfg: ConfigType<typeof queueConfig>) => ({
            connection: {
              host: cfg.host,
              port: cfg.port,
            },
          }),
        }),
        VideosModule,
      ],
    }).compile();

    await module.init();

    dataSource = module.get(DataSource);
    videosService = module.get(VideosService);
    storageService = module.get(StorageService);
    videoQueue = module.get<Queue<{ videoId: string }>>(
      getQueueToken(VIDEO_PROCESSING_QUEUE),
    );
    userRepository = dataSource.getRepository(User);
    channelRepository = dataSource.getRepository(Channel);
    videoRepository = dataSource.getRepository(Video);

    // Pause queue while publisher integration assertions inspect queued jobs
    await videoQueue.pause();
  });

  afterAll(async () => {
    for (const key of createdStorageKeys) {
      try {
        await storageService.deleteObject(key);
      } catch {
        // best-effort cleanup
      }
    }
    try {
      await videoQueue.drain(true);
      await videoQueue.resume();
    } finally {
      await module.close();
    }
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    await videoQueue.drain(true);
  });

  let counter = 0;
  async function createUserWithChannel(): Promise<{
    user: User;
    channel: Channel;
  }> {
    const idx = ++counter;
    const user = await userRepository.save(
      userRepository.create({
        email: `vid_svc_user_${idx}@example.com`,
        password: 'hashed_password',
      }),
    );
    const channel = await channelRepository.save(
      channelRepository.create({
        name: `Creator ${idx}`,
        nickname: `creator_chan_${idx}`,
        user_id: user.id,
      }),
    );
    return { user, channel };
  }

  it('should initiateUpload, persist draft Video, upload part to MinIO, completeUpload -> processing, and enqueue process-video job in Redis', async () => {
    const { user, channel } = await createUserWithChannel();
    const payload = Buffer.alloc(64 * 1024, 0x55);

    const session = await videosService.initiateUpload(user.id, {
      title: 'Integration Lecture',
      originalFilename: 'lecture.mp4',
      mimeType: 'video/mp4',
      sizeBytes: payload.length,
    });

    expect(session.status).toBe(VideoStatus.DRAFT);
    expect(session.shortCode).toMatch(/^[A-Za-z0-9_-]{11}$/);
    expect(session.totalParts).toBe(1);
    expect(session.parts).toHaveLength(1);

    const dbDraft = await videoRepository
      .createQueryBuilder('v')
      .addSelect('v.upload_id')
      .where('v.id = :id', { id: session.videoId })
      .getOne();
    expect(dbDraft).not.toBeNull();
    expect(dbDraft?.channel_id).toBe(channel.id);
    expect(dbDraft?.status).toBe(VideoStatus.DRAFT);
    expect(dbDraft?.upload_id).toBe(session.uploadId);
    createdStorageKeys.push(dbDraft!.storage_key);

    // Direct PUT to presigned MinIO URL (zero bytes passing through NestJS API)
    const putRes = await fetch(session.parts[0].uploadUrl, {
      method: 'PUT',
      body: payload,
    });
    expect(putRes.status).toBe(200);
    const etag = putRes.headers.get('etag');
    expect(etag).toBeTruthy();

    const completed = await videosService.completeUpload(
      user.id,
      session.videoId,
      {
        parts: [{ partNumber: 1, etag: etag! }],
      },
    );

    expect(completed.status).toBe(VideoStatus.PROCESSING);
    expect(completed.shortCode).toBe(session.shortCode);
    expect(completed.thumbnailUrl).toBeNull();

    const dbProcessing = await videoRepository
      .createQueryBuilder('v')
      .addSelect('v.upload_id')
      .where('v.id = :id', { id: session.videoId })
      .getOne();
    expect(dbProcessing?.status).toBe(VideoStatus.PROCESSING);
    expect(dbProcessing?.upload_id).toBeNull();

    // Verify MinIO object exists with exact size
    const storedStream = await storageService.getObjectStream(
      dbProcessing!.storage_key,
    );
    expect(storedStream.contentLength).toBe(payload.length);
    storedStream.stream.destroy();

    // Verify BullMQ job was published to Redis with contract options
    const job = await videoQueue.getJob(session.videoId);
    expect(job).toBeDefined();
    expect(job?.name).toBe(VIDEO_PROCESS_JOB);
    expect(job?.data).toEqual({ videoId: session.videoId });
    expect(job?.opts.attempts).toBe(3);
    expect(job?.opts.backoff).toEqual({ type: 'exponential', delay: 1000 });
    await job?.remove();
  }, 30000);

  it('should abortUpload by aborting multipart upload in MinIO and removing the draft row from PostgreSQL', async () => {
    const { user } = await createUserWithChannel();

    const session = await videosService.initiateUpload(user.id, {
      originalFilename: 'cancelled.mp4',
      mimeType: 'video/mp4',
      sizeBytes: 32 * 1024,
    });

    await videosService.abortUpload(user.id, session.videoId);

    const remaining = await videoRepository.findOneBy({ id: session.videoId });
    expect(remaining).toBeNull();

    // Subsequent PUT to aborted multipart upload URL is rejected by MinIO
    const putAfterAbort = await fetch(session.parts[0].uploadUrl, {
      method: 'PUT',
      body: Buffer.alloc(1024, 0x11),
    });
    expect(putAfterAbort.status).toBeGreaterThanOrEqual(400);
  });
});
