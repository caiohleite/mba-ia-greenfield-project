import { randomUUID } from 'node:crypto';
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
import type { PresignedPartResponseDto } from '../src/videos/dto/presigned-part-response.dto';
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

describe('videos-parts-presign', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let videoRepository: Repository<Video>;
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
  async function registerAndLogin(): Promise<string> {
    const idx = ++userCounter;
    const email = `presign_user_${idx}@example.com`;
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

  async function initDraftUpload(
    ownerToken: string,
  ): Promise<UploadSessionResponseDto> {
    const res = await request(app.getHttpServer())
      .post('/videos/uploads')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Resumable Upload',
        originalFilename: 'resumable.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 15 * 1024 * 1024,
      })
      .expect(201);

    const session = res.body as UploadSessionResponseDto;
    const stored = await videoRepository.findOneBy({ id: session.videoId });
    if (stored) {
      openUploads.push({ key: stored.storage_key, uploadId: session.uploadId });
    }
    return session;
  }

  // Group 1: Re-assinar parte de upload multipart em andamento
  it('dono-reassina-parte-e-recebe-url-valida', async () => {
    const ownerToken = await registerAndLogin();
    const session = await initDraftUpload(ownerToken);

    const res = await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/parts/1/presign`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const body = res.body as PresignedPartResponseDto;
    expect(body.partNumber).toBe(1);
    expect(body.uploadUrl).toBeTruthy();
    expect(body.expiresInSeconds).toBeGreaterThan(0);

    const putRes = await fetch(body.uploadUrl, {
      method: 'PUT',
      body: Buffer.alloc(1024, 0x41),
    });
    expect(putRes.status).toBe(200);
    expect(putRes.headers.get('etag')).toBeTruthy();
  });

  it('rejeita-sem-token-e-nao-dono', async () => {
    const ownerToken = await registerAndLogin();
    const nonOwnerToken = await registerAndLogin();
    const session = await initDraftUpload(ownerToken);

    await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/parts/1/presign`)
      .expect(401);

    const forbiddenRes = await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/parts/1/presign`)
      .set('Authorization', `Bearer ${nonOwnerToken}`)
      .expect(403);

    expect((forbiddenRes.body as ErrorBody).error).toBe('VIDEO_FORBIDDEN');
  });

  it('rejeita-parametros-invalidos', async () => {
    const ownerToken = await registerAndLogin();
    const session = await initDraftUpload(ownerToken);

    const badIdRes = await request(app.getHttpServer())
      .post('/videos/not-a-uuid/parts/1/presign')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(400);
    expect((badIdRes.body as ErrorBody).error).toBe('VALIDATION_ERROR');

    const badPartRes = await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/parts/0/presign`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(400);
    expect((badPartRes.body as ErrorBody).error).toBe('VALIDATION_ERROR');
  });

  it('rejeita-video-inexistente-ou-fora-de-draft', async () => {
    const ownerToken = await registerAndLogin();
    const session = await initDraftUpload(ownerToken);

    const notFoundRes = await request(app.getHttpServer())
      .post(`/videos/${randomUUID()}/parts/1/presign`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(404);
    expect((notFoundRes.body as ErrorBody).error).toBe('VIDEO_NOT_FOUND');

    await videoRepository.update(
      { id: session.videoId },
      { status: VideoStatus.PROCESSING },
    );

    const invalidStateRes = await request(app.getHttpServer())
      .post(`/videos/${session.videoId}/parts/1/presign`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(409);
    expect((invalidStateRes.body as ErrorBody).error).toBe(
      'INVALID_VIDEO_STATE',
    );
  });
});
