import { execFile } from 'node:child_process';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ThrottlerStorage,
  type ThrottlerStorageService,
} from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource, type Repository } from 'typeorm';
import { AppModule } from '../src/app.module';
import { DomainExceptionFilter } from '../src/common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../src/common/filters/validation-exception.filter';
import { MailService } from '../src/mail/mail.service';
import { StorageService } from '../src/storage/storage.service';
import { cleanAllTables } from '../src/test/create-test-data-source';
import type { UploadSessionResponseDto } from '../src/videos/dto/upload-session-response.dto';
import type { CompleteUploadResponseDto } from '../src/videos/dto/video-response.dto';
import { VideoStatus } from '../src/videos/entities/video-status.enum';
import { Video } from '../src/videos/entities/video.entity';

interface ErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
}

interface LoginBody {
  access_token: string;
}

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

describe('videos-complete', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let videoRepository: Repository<Video>;
  let storageService: StorageService;
  let throttlerStorage: ThrottlerStorageService;
  let fixtureBuffer: Buffer;
  const createdStorageKeys: string[] = [];
  const openUploads: Array<{ key: string; uploadId: string }> = [];

  beforeAll(async () => {
    fixtureBuffer = await generateMp4FixtureBuffer();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(
      new DomainExceptionFilter(),
      new ValidationExceptionFilter(),
    );
    await app.init();

    dataSource = moduleFixture.get(DataSource);
    videoRepository = dataSource.getRepository(Video);
    storageService = moduleFixture.get(StorageService);
    throttlerStorage =
      moduleFixture.get<ThrottlerStorageService>(ThrottlerStorage);
  }, 30000);

  afterAll(async () => {
    for (const item of openUploads) {
      try {
        await storageService.abortMultipartUpload(item.key, item.uploadId);
      } catch {
        // best-effort cleanup
      }
    }
    for (const key of createdStorageKeys) {
      try {
        await storageService.deleteObject(key);
      } catch {
        // best-effort cleanup
      }
    }
    await app.close();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    throttlerStorage.storage.clear();
  });

  let userCounter = 0;
  async function registerAndLogin(): Promise<string> {
    const idx = ++userCounter;
    const email = `complete_user_${idx}@example.com`;
    const password = 'Password123!';

    const mailService = app.get(MailService);
    let confirmationToken = '';
    jest
      .spyOn(mailService, 'sendConfirmationEmail')
      .mockImplementationOnce((_to: string, _name: string, token: string) => {
        confirmationToken = token;
        return Promise.resolve();
      });

    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password })
      .expect(201);

    await request(app.getHttpServer())
      .get('/auth/confirm-email')
      .query({ token: confirmationToken })
      .expect(204);

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);

    return (loginRes.body as LoginBody).access_token;
  }

  async function initAndUploadSinglePart(
    ownerToken: string,
    payload: Buffer,
  ): Promise<{ session: UploadSessionResponseDto; etag: string }> {
    const initRes = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Complete E2E Video',
        originalFilename: 'complete-e2e.mp4',
        mimeType: 'video/mp4',
        sizeBytes: payload.length,
      })
      .expect(201);

    const session = initRes.body as UploadSessionResponseDto;
    const stored = await videoRepository.findOneBy({ id: session.videoId });
    if (stored) {
      createdStorageKeys.push(stored.storage_key);
      createdStorageKeys.push(
        storageService.buildThumbnailKey(stored.channel_id, stored.id),
      );
      openUploads.push({ key: stored.storage_key, uploadId: session.uploadId });
    }

    const putRes = await fetch(session.parts[0].uploadUrl, {
      method: 'PUT',
      body: new Uint8Array(payload),
    });
    expect(putRes.status).toBe(200);
    const etag = putRes.headers.get('etag') ?? '';
    expect(etag).toBeTruthy();

    return { session, etag };
  }

  async function waitForWorkerStatus(
    videoId: string,
    timeoutMs = 60_000,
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
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`Timed out waiting for video-worker on video ${videoId}`);
  }

  // Group 1: Finalizar upload multipart e processar vídeo em segundo plano
  it('completa-upload-e-worker-marca-ready', async () => {
    const ownerToken = await registerAndLogin();
    const { session, etag } = await initAndUploadSinglePart(
      ownerToken,
      fixtureBuffer,
    );

    const res = await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        parts: [{ partNumber: 1, etag }],
      })
      .expect(200);

    const body = res.body as CompleteUploadResponseDto;
    expect(body.status).toBe('processing');
    expect(body.shortCode).toBe(session.shortCode);
    expect(body.streamUrl).toBe(`/videos/${session.shortCode}/stream`);
    expect(body.downloadUrl).toBe(`/videos/${session.shortCode}/download`);
    expect(body.thumbnailUrl).toBeNull();

    const processed = await waitForWorkerStatus(session.videoId);
    expect(processed.status).toBe(VideoStatus.READY);
    expect(processed.duration_seconds).toBeGreaterThan(0);
    expect(processed.width).toBe(320);
    expect(processed.height).toBe(240);
    expect(processed.video_codec).toBe('h264');
    expect(processed.thumbnail_key).toBe(
      `thumbnails/${processed.channel_id}/${processed.id}/thumb.jpg`,
    );
  }, 60000);

  it('arquivo-corrompido-worker-marca-failed', async () => {
    const ownerToken = await registerAndLogin();
    const garbageBuffer = Buffer.from(
      'corrupted-non-video-binary-stream-payload',
      'utf8',
    );
    const { session, etag } = await initAndUploadSinglePart(
      ownerToken,
      garbageBuffer,
    );

    const res = await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        parts: [{ partNumber: 1, etag }],
      })
      .expect(200);

    expect((res.body as CompleteUploadResponseDto).status).toBe('processing');

    const failed = await waitForWorkerStatus(session.videoId);
    expect(failed.status).toBe(VideoStatus.FAILED);
    expect(failed.error_reason).toBeTruthy();
  }, 60000);

  it('rejeita-sem-token-e-nao-dono', async () => {
    const ownerToken = await registerAndLogin();
    const nonOwnerToken = await registerAndLogin();
    const { session, etag } = await initAndUploadSinglePart(
      ownerToken,
      fixtureBuffer,
    );

    await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/complete`)
      .send({ parts: [{ partNumber: 1, etag }] })
      .expect(401);

    const forbiddenRes = await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/complete`)
      .set('Authorization', `Bearer ${nonOwnerToken}`)
      .send({ parts: [{ partNumber: 1, etag }] })
      .expect(403);

    expect((forbiddenRes.body as ErrorBody).error).toBe('VIDEO_FORBIDDEN');
  });

  it('rejeita-parts-invalidas-e-etag-rejeitado-pelo-storage', async () => {
    const ownerToken = await registerAndLogin();
    const { session } = await initAndUploadSinglePart(
      ownerToken,
      fixtureBuffer,
    );

    const emptyPartsRes = await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ parts: [] })
      .expect(400);
    expect((emptyPartsRes.body as ErrorBody).error).toBe('VALIDATION_ERROR');

    const invalidEtagRes = await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ parts: [{ partNumber: 1, etag: '"invalid-etag"' }] })
      .expect(400);
    expect((invalidEtagRes.body as ErrorBody).error).toBe(
      'MULTIPART_COMPLETION_FAILED',
    );

    const stillDraft = await videoRepository.findOneBy({ id: session.videoId });
    expect(stillDraft?.status).toBe(VideoStatus.DRAFT);
  });

  it('rejeita-video-fora-de-draft', async () => {
    const ownerToken = await registerAndLogin();
    const { session, etag } = await initAndUploadSinglePart(
      ownerToken,
      fixtureBuffer,
    );

    await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ parts: [{ partNumber: 1, etag }] })
      .expect(200);

    const repeatRes = await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ parts: [{ partNumber: 1, etag }] })
      .expect(409);

    expect((repeatRes.body as ErrorBody).error).toBe('INVALID_VIDEO_STATE');

    // Wait for background worker to finish before next test cleans tables
    await waitForWorkerStatus(session.videoId);
  }, 60000);
});
