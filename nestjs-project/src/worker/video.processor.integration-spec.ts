import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { getQueueToken } from '@nestjs/bullmq';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { DataSource, type Repository } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { StorageService } from '../storage/storage.service';
import { cleanAllTables } from '../test/create-test-data-source';
import { User } from '../users/entities/user.entity';
import { VideoStatus } from '../videos/entities/video-status.enum';
import { Video } from '../videos/entities/video.entity';
import {
  VIDEO_PROCESS_JOB,
  VIDEO_PROCESSING_QUEUE,
} from '../videos/videos.constants';
import { WorkerModule } from './worker.module';

function generateMp4FixtureBuffer(): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    execFile(
      'ffmpeg',
      [
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=1.5:size=320x240:rate=15',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        'frag_keyframe+empty_moov',
        '-f',
        'mp4',
        'pipe:1',
      ],
      { encoding: 'buffer', maxBuffer: 10 * 1024 * 1024, shell: false },
      (error, stdout) => {
        if (error) {
          reject(new Error(error.message));
          return;
        }
        resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout));
      },
    );
  });
}

async function readStreamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(
      Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array),
    );
  }
  return Buffer.concat(chunks);
}

describe('VideoProcessor + MediaProbeService (integration — DB + MinIO + Redis + FFmpeg)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let storageService: StorageService;
  let videoQueue: Queue<{ videoId: string }>;
  let userRepository: Repository<User>;
  let channelRepository: Repository<Channel>;
  let videoRepository: Repository<Video>;
  let mp4Fixture: Buffer;
  const createdKeys: string[] = [];

  beforeAll(async () => {
    mp4Fixture = await generateMp4FixtureBuffer();

    module = await Test.createTestingModule({
      imports: [WorkerModule],
    }).compile();

    await module.init();

    dataSource = module.get(DataSource);
    storageService = module.get(StorageService);
    videoQueue = module.get<Queue<{ videoId: string }>>(
      getQueueToken(VIDEO_PROCESSING_QUEUE),
    );
    userRepository = dataSource.getRepository(User);
    channelRepository = dataSource.getRepository(Channel);
    videoRepository = dataSource.getRepository(Video);
  }, 30000);

  afterAll(async () => {
    for (const key of createdKeys) {
      try {
        await storageService.deleteObject(key);
      } catch {
        // best-effort cleanup
      }
    }
    await module.close();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
  });

  let counter = 0;
  async function createChannel(): Promise<Channel> {
    const idx = ++counter;
    const user = await userRepository.save(
      userRepository.create({
        email: `worker_int_${idx}@example.com`,
        password: 'hashed_password',
      }),
    );
    return channelRepository.save(
      channelRepository.create({
        name: `Worker Chan ${idx}`,
        nickname: `worker_chan_${idx}`,
        user_id: user.id,
      }),
    );
  }

  async function waitForTerminalStatus(
    videoId: string,
    timeoutMs = 30_000,
  ): Promise<Video> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const current = await videoRepository.findOneBy({ id: videoId });
      if (
        current &&
        (current.status === VideoStatus.READY ||
          current.status === VideoStatus.FAILED)
      ) {
        return current;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`Timed out waiting for video ${videoId} to settle`);
  }

  it('should extract duration/dimensions/codec via ffprobe, store JPEG thumbnail in MinIO, and mark video ready', async () => {
    const channel = await createChannel();
    const videoId = randomUUID();
    const storageKey = storageService.buildVideoKey(channel.id, videoId, 'mp4');
    const expectedThumbKey = storageService.buildThumbnailKey(
      channel.id,
      videoId,
    );
    createdKeys.push(storageKey, expectedThumbKey);

    await storageService.putObject(storageKey, mp4Fixture, 'video/mp4');

    await videoRepository.save(
      videoRepository.create({
        id: videoId,
        channel_id: channel.id,
        short_code: 'wOrKeRrEaDy',
        title: 'Valid MP4 Fixture',
        status: VideoStatus.PROCESSING,
        original_filename: 'fixture.mp4',
        mime_type: 'video/mp4',
        size_bytes: String(mp4Fixture.length),
        storage_key: storageKey,
      }),
    );

    await videoQueue.add(
      VIDEO_PROCESS_JOB,
      { videoId },
      {
        jobId: videoId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
      },
    );

    const processed = await waitForTerminalStatus(videoId);

    expect(processed.status).toBe(VideoStatus.READY);
    expect(processed.duration_seconds).toBeGreaterThan(0);
    expect(processed.width).toBe(320);
    expect(processed.height).toBe(240);
    expect(processed.video_codec).toBe('h264');
    expect(processed.thumbnail_key).toBe(expectedThumbKey);
    expect(processed.error_reason).toBeNull();

    const thumbObj = await storageService.getObjectStream(expectedThumbKey);
    const thumbBytes = await readStreamToBuffer(thumbObj.stream);
    expect(thumbBytes.length).toBeGreaterThan(100);
    expect(thumbBytes[0]).toBe(0xff);
    expect(thumbBytes[1]).toBe(0xd8);
    expect(thumbBytes[2]).toBe(0xff);
  }, 45000);

  it('should immediately mark corrupted non-video bytes as failed with error_reason via UnrecoverableError', async () => {
    const channel = await createChannel();
    const videoId = randomUUID();
    const storageKey = storageService.buildVideoKey(channel.id, videoId, 'mp4');
    createdKeys.push(storageKey);

    const garbageBytes = Buffer.from(
      'not-a-valid-mp4-container-payload',
      'utf8',
    );
    await storageService.putObject(storageKey, garbageBytes, 'video/mp4');

    await videoRepository.save(
      videoRepository.create({
        id: videoId,
        channel_id: channel.id,
        short_code: 'wOrKeRfAiL1',
        title: 'Corrupted Payload',
        status: VideoStatus.PROCESSING,
        original_filename: 'broken.mp4',
        mime_type: 'video/mp4',
        size_bytes: String(garbageBytes.length),
        storage_key: storageKey,
      }),
    );

    await videoQueue.add(
      VIDEO_PROCESS_JOB,
      { videoId },
      {
        jobId: videoId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
      },
    );

    const failed = await waitForTerminalStatus(videoId);

    expect(failed.status).toBe(VideoStatus.FAILED);
    expect(failed.error_reason).toBeTruthy();
    expect(failed.thumbnail_key).toBeNull();
  }, 30000);
});
