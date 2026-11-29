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
import { Channel } from '../src/channels/entities/channel.entity';
import { DomainExceptionFilter } from '../src/common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../src/common/filters/validation-exception.filter';
import { MailService } from '../src/mail/mail.service';
import { StorageService } from '../src/storage/storage.service';
import { cleanAllTables } from '../src/test/create-test-data-source';
import type { UploadSessionResponseDto } from '../src/videos/dto/upload-session-response.dto';
import type { VideoResponseDto } from '../src/videos/dto/video-response.dto';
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

interface RegisterBody {
  id: string;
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

describe('videos-get-by-shortcode', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let videoRepository: Repository<Video>;
  let channelRepository: Repository<Channel>;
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
    channelRepository = dataSource.getRepository(Channel);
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
  async function registerAndLogin(): Promise<{
    userId: string;
    channelId: string;
    accessToken: string;
  }> {
    const idx = ++userCounter;
    const email = `shortcode_user_${idx}@example.com`;
    const password = 'Password123!';

    const mailService = app.get(MailService);
    let confirmationToken = '';
    jest
      .spyOn(mailService, 'sendConfirmationEmail')
      .mockImplementationOnce((_to: string, _name: string, token: string) => {
        confirmationToken = token;
        return Promise.resolve();
      });

    const regRes = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password })
      .expect(201);
    const userId = (regRes.body as RegisterBody).id;

    await request(app.getHttpServer())
      .get('/auth/confirm-email')
      .query({ token: confirmationToken })
      .expect(204);

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);

    const channel = await channelRepository.findOneByOrFail({
      user_id: userId,
    });
    return {
      userId,
      channelId: channel.id,
      accessToken: (loginRes.body as LoginBody).access_token,
    };
  }

  async function waitForReady(
    videoId: string,
    timeoutMs = 60_000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const current = await videoRepository.findOneBy({ id: videoId });
      if (current?.status === VideoStatus.READY) {
        return;
      }
      if (current?.status === VideoStatus.FAILED) {
        throw new Error(`Worker failed video: ${current.error_reason}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`Timed out waiting for video ${videoId} to become ready`);
  }

  // Group 1: Consultar metadados e URL única de vídeo por shortCode
  it('anonimo-consulta-video-ready-com-metadados-e-urls', async () => {
    const { channelId, accessToken } = await registerAndLogin();

    const initRes = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        title: 'Ready Public Video',
        originalFilename: 'public-ready.mp4',
        mimeType: 'video/mp4',
        sizeBytes: fixtureBuffer.length,
      })
      .expect(201);
    const session = initRes.body as UploadSessionResponseDto;

    const stored = await videoRepository.findOneBy({ id: session.videoId });
    if (stored) {
      createdStorageKeys.push(
        stored.storage_key,
        storageService.buildThumbnailKey(stored.channel_id, stored.id),
      );
    }

    const putRes = await fetch(session.parts[0].uploadUrl, {
      method: 'PUT',
      body: new Uint8Array(fixtureBuffer),
    });
    const etag = putRes.headers.get('etag') ?? '';

    await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/complete`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ parts: [{ partNumber: 1, etag }] })
      .expect(200);

    await waitForReady(session.videoId);

    const getRes = await request(app.getHttpServer())
      .get(`/videos/${session.shortCode}`)
      .expect(200);

    const body = getRes.body as VideoResponseDto;
    expect(body.id).toBe(session.videoId);
    expect(body.channelId).toBe(channelId);
    expect(body.shortCode).toBe(session.shortCode);
    expect(body.title).toBe('Ready Public Video');
    expect(body.status).toBe('ready');
    expect(body.durationSeconds).toBeGreaterThan(0);
    expect(body.width).toBe(320);
    expect(body.height).toBe(240);
    expect(body.videoCodec).toBe('h264');
    expect(body.watchUrl).toBe(`/videos/${session.shortCode}`);
    expect(body.streamUrl).toBe(`/videos/${session.shortCode}/stream`);
    expect(body.downloadUrl).toBe(`/videos/${session.shortCode}/download`);
    expect(body.thumbnailUrl).toBe(`/videos/${session.shortCode}/thumbnail`);
  }, 60000);

  it('consulta-video-draft-ou-processing-retorna-urls-de-midia-nulas', async () => {
    const { accessToken } = await registerAndLogin();

    const initRes = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        title: 'Draft Video',
        originalFilename: 'draft.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 4096,
      })
      .expect(201);
    const session = initRes.body as UploadSessionResponseDto;
    const stored = await videoRepository.findOneBy({ id: session.videoId });
    if (stored) {
      openUploads.push({ key: stored.storage_key, uploadId: session.uploadId });
    }

    const draftRes = await request(app.getHttpServer())
      .get(`/videos/${session.shortCode}`)
      .expect(200);
    const draftBody = draftRes.body as VideoResponseDto;
    expect(draftBody.status).toBe('draft');
    expect(draftBody.streamUrl).toBeNull();
    expect(draftBody.downloadUrl).toBeNull();
    expect(draftBody.thumbnailUrl).toBeNull();

    await videoRepository.update(
      { id: session.videoId },
      { status: VideoStatus.PROCESSING },
    );

    const procRes = await request(app.getHttpServer())
      .get(`/videos/${session.shortCode}`)
      .expect(200);
    const procBody = procRes.body as VideoResponseDto;
    expect(procBody.status).toBe('processing');
    expect(procBody.streamUrl).toBeNull();
    expect(procBody.downloadUrl).toBeNull();
    expect(procBody.thumbnailUrl).toBeNull();
  });

  it('multiplos-videos-recebem-shortcodes-unicos-sem-colisao', async () => {
    const chanA = await registerAndLogin();
    const chanB = await registerAndLogin();

    const resA = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${chanA.accessToken}`)
      .send({
        title: 'Vídeo A',
        originalFilename: 'video-a.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 2048,
      })
      .expect(201);
    const sessionA = resA.body as UploadSessionResponseDto;

    const resB = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${chanB.accessToken}`)
      .send({
        title: 'Vídeo B',
        originalFilename: 'video-b.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 2048,
      })
      .expect(201);
    const sessionB = resB.body as UploadSessionResponseDto;

    for (const s of [sessionA, sessionB]) {
      const row = await videoRepository.findOneBy({ id: s.videoId });
      if (row) {
        openUploads.push({ key: row.storage_key, uploadId: s.uploadId });
      }
    }

    expect(sessionA.shortCode).not.toBe(sessionB.shortCode);
    expect(sessionA.shortCode).toMatch(/^[A-Za-z0-9_-]{11}$/);
    expect(sessionB.shortCode).toMatch(/^[A-Za-z0-9_-]{11}$/);

    const getA = await request(app.getHttpServer())
      .get(`/videos/${sessionA.shortCode}`)
      .expect(200);
    const bodyA = getA.body as VideoResponseDto;
    expect(bodyA.id).toBe(sessionA.videoId);
    expect(bodyA.channelId).toBe(chanA.channelId);
    expect(bodyA.title).toBe('Vídeo A');

    const getB = await request(app.getHttpServer())
      .get(`/videos/${sessionB.shortCode}`)
      .expect(200);
    const bodyB = getB.body as VideoResponseDto;
    expect(bodyB.id).toBe(sessionB.videoId);
    expect(bodyB.channelId).toBe(chanB.channelId);
    expect(bodyB.title).toBe('Vídeo B');
  });

  it('retorna-404-para-shortcode-inexistente', async () => {
    const res = await request(app.getHttpServer())
      .get('/videos/AbCdEfGhIjK')
      .expect(404);

    expect((res.body as ErrorBody).error).toBe('VIDEO_NOT_FOUND');
  });
});
