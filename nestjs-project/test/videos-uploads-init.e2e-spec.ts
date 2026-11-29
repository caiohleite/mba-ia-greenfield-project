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
import { VideoStatus } from '../src/videos/entities/video-status.enum';
import { Video } from '../src/videos/entities/video.entity';

interface ErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
}

interface LoginBody {
  access_token: string;
  refresh_token: string;
}

interface RegisterBody {
  id: string;
  email: string;
}

describe('videos-uploads-init', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let videoRepository: Repository<Video>;
  let channelRepository: Repository<Channel>;
  let storageService: StorageService;
  let throttlerStorage: ThrottlerStorageService;
  const openUploads: Array<{ key: string; uploadId: string }> = [];

  beforeAll(async () => {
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
  });

  afterAll(async () => {
    for (const item of openUploads) {
      try {
        await storageService.abortMultipartUpload(item.key, item.uploadId);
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
    accessToken: string;
  }> {
    const idx = ++userCounter;
    const email = `uploads_init_${idx}@example.com`;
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
    const regBody = regRes.body as RegisterBody;

    await request(app.getHttpServer())
      .get('/auth/confirm-email')
      .query({ token: confirmationToken })
      .expect(204);

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    const loginBody = loginRes.body as LoginBody;

    return { userId: regBody.id, accessToken: loginBody.access_token };
  }

  // Group 1: Iniciar upload multipart com pré-cadastro em rascunho
  it('inicia-upload-valido-retorna-draft-e-partes-presignadas', async () => {
    const { userId, accessToken } = await registerAndLogin();

    const res = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        title: 'Aula 01',
        originalFilename: 'aula-01.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 26214400,
      })
      .expect(201);

    const body = res.body as UploadSessionResponseDto;
    expect(body.videoId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(body.shortCode).toMatch(/^[A-Za-z0-9_-]{11}$/);
    expect(body.status).toBe('draft');
    expect(body.uploadId).toBeTruthy();
    expect(body.partSizeBytes).toBeGreaterThan(0);
    expect(body.totalParts).toBe(3);
    expect(body.parts).toHaveLength(body.totalParts);
    expect(body.parts[0]?.partNumber).toBe(1);
    expect(body.parts[0]?.uploadUrl).toContain('uploadId=');

    const channel = await channelRepository.findOneBy({ user_id: userId });
    const stored = await videoRepository.findOneBy({ id: body.videoId });
    expect(stored).not.toBeNull();
    expect(stored?.status).toBe(VideoStatus.DRAFT);
    expect(stored?.size_bytes).toBe('26214400');
    expect(stored?.channel_id).toBe(channel?.id);

    if (stored) {
      openUploads.push({ key: stored.storage_key, uploadId: body.uploadId });
    }
  });

  it('inicia-upload-de-10-gib-no-limite-aceito', async () => {
    const { accessToken } = await registerAndLogin();

    const res = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        originalFilename: '4k-10gib.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 10737418240,
      })
      .expect(201);

    const body = res.body as UploadSessionResponseDto;
    expect(body.status).toBe('draft');
    expect(body.totalParts).toBeLessThanOrEqual(10000);
    expect(body.parts).toHaveLength(body.totalParts);

    const stored = await videoRepository.findOneBy({ id: body.videoId });
    expect(stored?.size_bytes).toBe('10737418240');
    if (stored) {
      openUploads.push({ key: stored.storage_key, uploadId: body.uploadId });
    }
  });

  it('rejeita-requisicao-sem-token', async () => {
    await request(app.getHttpServer())
      .post('/videos/uploads')
      .send({
        originalFilename: 'aula-01.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1024,
      })
      .expect(401);

    expect(await videoRepository.count()).toBe(0);
  });

  it('rejeita-payload-invalido-com-validation-error', async () => {
    const { accessToken } = await registerAndLogin();

    const res = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        originalFilename: 'aula-01.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 0,
        foo: 'bar',
      })
      .expect(400);

    const body = res.body as ErrorBody;
    expect(body.error).toBe('VALIDATION_ERROR');
    expect(await videoRepository.count()).toBe(0);
  });

  it('rejeita-arquivo-acima-de-10-gib-e-mime-nao-suportado', async () => {
    const { accessToken } = await registerAndLogin();

    const tooLargeRes = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        originalFilename: 'too-large.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 10737418241,
      })
      .expect(413);

    expect((tooLargeRes.body as ErrorBody).error).toBe('VIDEO_TOO_LARGE');

    const badMimeRes = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        originalFilename: 'slides.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 4096,
      })
      .expect(415);

    expect((badMimeRes.body as ErrorBody).error).toBe(
      'UNSUPPORTED_VIDEO_MIME_TYPE',
    );
    expect(await videoRepository.count()).toBe(0);
  });
});
