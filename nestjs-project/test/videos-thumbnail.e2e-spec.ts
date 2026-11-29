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

function binaryParser(
  res: request.Response,
  callback: (err: Error | null, body: Buffer) => void,
): void {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer | Uint8Array) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  });
  res.on('end', () => callback(null, Buffer.concat(chunks)));
  res.on('error', (err: Error) => callback(err, Buffer.alloc(0)));
}

describe('videos-thumbnail', () => {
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
    const email = `thumbnail_user_${idx}@example.com`;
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

  async function createReadyVideo(): Promise<UploadSessionResponseDto> {
    const accessToken = await registerAndLogin();

    const initRes = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        title: 'Thumbnail Lecture',
        originalFilename: 'thumb-lecture.mp4',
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

    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      const current = await videoRepository.findOneBy({ id: session.videoId });
      if (current?.status === VideoStatus.READY) {
        return session;
      }
      if (current?.status === VideoStatus.FAILED) {
        throw new Error(`Worker failed: ${current.error_reason}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error('Timed out waiting for ready video');
  }

  // Group 1: Servir thumbnail JPEG gerada automaticamente a partir do vídeo
  it('anonimo-obtem-thumbnail-jpeg-gerada-pelo-worker', async () => {
    const session = await createReadyVideo();

    const res = await request(app.getHttpServer())
      .get(`/videos/${session.shortCode}/thumbnail`)
      .buffer(true)
      .parse(binaryParser)
      .expect(200);

    expect(res.headers['content-type']).toContain('image/jpeg');
    expect(res.headers['cache-control']).toBe('public, max-age=86400');

    const body = res.body as Buffer;
    expect(Buffer.isBuffer(body)).toBe(true);
    expect(body.length).toBeGreaterThan(0);
    expect(body[0]).toBe(0xff);
    expect(body[1]).toBe(0xd8);
    expect(body[2]).toBe(0xff);
  }, 60000);

  it('rejeita-thumbnail-de-video-nao-pronto-com-409', async () => {
    const accessToken = await registerAndLogin();

    const initRes = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        title: 'Draft Thumb',
        originalFilename: 'draft-thumb.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 2048,
      })
      .expect(201);
    const session = initRes.body as UploadSessionResponseDto;
    const stored = await videoRepository.findOneBy({ id: session.videoId });
    if (stored) {
      openUploads.push({ key: stored.storage_key, uploadId: session.uploadId });
    }

    const draftRes = await request(app.getHttpServer())
      .get(`/videos/${session.shortCode}/thumbnail`)
      .expect(409);
    expect((draftRes.body as ErrorBody).error).toBe('VIDEO_NOT_READY');

    await videoRepository.update(
      { id: session.videoId },
      { status: VideoStatus.PROCESSING },
    );
    const procRes = await request(app.getHttpServer())
      .get(`/videos/${session.shortCode}/thumbnail`)
      .expect(409);
    expect((procRes.body as ErrorBody).error).toBe('VIDEO_NOT_READY');

    await videoRepository.update(
      { id: session.videoId },
      { status: VideoStatus.FAILED },
    );
    const failedRes = await request(app.getHttpServer())
      .get(`/videos/${session.shortCode}/thumbnail`)
      .expect(409);
    expect((failedRes.body as ErrorBody).error).toBe('VIDEO_NOT_READY');
  });

  it('retorna-404-para-shortcode-inexistente-ou-thumbnail-ausente', async () => {
    const missingVideoRes = await request(app.getHttpServer())
      .get('/videos/NaoExiste11/thumbnail')
      .expect(404);
    expect((missingVideoRes.body as ErrorBody).error).toBe('VIDEO_NOT_FOUND');

    const session = await createReadyVideo();
    await videoRepository.update(
      { id: session.videoId },
      { thumbnail_key: null },
    );

    const missingThumbRes = await request(app.getHttpServer())
      .get(`/videos/${session.shortCode}/thumbnail`)
      .expect(404);
    expect((missingThumbRes.body as ErrorBody).error).toBe(
      'VIDEO_THUMBNAIL_NOT_FOUND',
    );
  }, 60000);
});
