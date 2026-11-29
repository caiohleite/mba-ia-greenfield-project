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

describe('videos-stream', () => {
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
    const email = `stream_user_${idx}@example.com`;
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
        title: 'Streamable Lecture',
        originalFilename: 'stream-lecture.mp4',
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

  // Group 1: Reproduzir vídeo via streaming HTTP Range sem download completo
  it('anonimo-stream-parcial-range-retorna-206', async () => {
    const session = await createReadyVideo();

    const res = await request(app.getHttpServer())
      .get(`/videos/${session.shortCode}/stream`)
      .set('Range', 'bytes=0-511')
      .buffer(true)
      .parse(binaryParser)
      .expect(206);

    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.headers['content-range']).toBe(
      `bytes 0-511/${fixtureBuffer.length}`,
    );
    expect(res.headers['content-length']).toBe('512');
    expect(res.headers['content-type']).toContain('video/mp4');

    const body = res.body as Buffer;
    expect(Buffer.isBuffer(body)).toBe(true);
    expect(body.length).toBe(512);
    expect(body.equals(fixtureBuffer.subarray(0, 512))).toBe(true);
  }, 60000);

  it('anonimo-stream-sem-range-retorna-200-completo', async () => {
    const session = await createReadyVideo();

    const res = await request(app.getHttpServer())
      .get(`/videos/${session.shortCode}/stream`)
      .buffer(true)
      .parse(binaryParser)
      .expect(200);

    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.headers['content-type']).toContain('video/mp4');
    expect(res.headers['content-length']).toBe(String(fixtureBuffer.length));

    const body = res.body as Buffer;
    expect(body.length).toBe(fixtureBuffer.length);
    expect(body.equals(fixtureBuffer)).toBe(true);
  }, 60000);

  it('rejeita-range-fora-dos-limites-com-416', async () => {
    const session = await createReadyVideo();

    const res = await request(app.getHttpServer())
      .get(`/videos/${session.shortCode}/stream`)
      .set('Range', 'bytes=999999999-1000000000')
      .expect(416);

    expect((res.body as ErrorBody).error).toBe('VIDEO_RANGE_NOT_SATISFIABLE');
    expect(res.headers['content-range']).toBe(
      `bytes */${fixtureBuffer.length}`,
    );
  }, 60000);

  it('rejeita-video-nao-pronto-com-409-e-inexistente-com-404', async () => {
    const accessToken = await registerAndLogin();

    const initRes = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        title: 'Not Ready Stream',
        originalFilename: 'not-ready.mp4',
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
      .get(`/videos/${session.shortCode}/stream`)
      .set('Range', 'bytes=0-511')
      .expect(409);
    expect((draftRes.body as ErrorBody).error).toBe('VIDEO_NOT_READY');

    await videoRepository.update(
      { id: session.videoId },
      { status: VideoStatus.PROCESSING },
    );
    const procRes = await request(app.getHttpServer())
      .get(`/videos/${session.shortCode}/stream`)
      .set('Range', 'bytes=0-511')
      .expect(409);
    expect((procRes.body as ErrorBody).error).toBe('VIDEO_NOT_READY');

    await videoRepository.update(
      { id: session.videoId },
      { status: VideoStatus.FAILED },
    );
    const failedRes = await request(app.getHttpServer())
      .get(`/videos/${session.shortCode}/stream`)
      .set('Range', 'bytes=0-511')
      .expect(409);
    expect((failedRes.body as ErrorBody).error).toBe('VIDEO_NOT_READY');

    const notFoundRes = await request(app.getHttpServer())
      .get('/videos/NaoExiste11/stream')
      .expect(404);
    expect((notFoundRes.body as ErrorBody).error).toBe('VIDEO_NOT_FOUND');
  });
});
