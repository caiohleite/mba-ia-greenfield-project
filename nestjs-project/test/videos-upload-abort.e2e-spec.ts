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

describe('videos-upload-abort', () => {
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
    const email = `abort_user_${idx}@example.com`;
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
        title: 'Abortable Upload',
        originalFilename: 'abort-me.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 8 * 1024 * 1024,
      })
      .expect(201);

    const session = res.body as UploadSessionResponseDto;
    const stored = await videoRepository.findOneBy({ id: session.videoId });
    if (stored) {
      openUploads.push({ key: stored.storage_key, uploadId: session.uploadId });
    }
    return session;
  }

  // Group 1: Abortar upload multipart em rascunho
  it('dono-aborta-rascunho-retorna-204', async () => {
    const ownerToken = await registerAndLogin();
    const session = await initDraftUpload(ownerToken);

    const res = await request(app.getHttpServer())
      .delete(`/videos/${session.videoId}/upload`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(204);

    expect(res.text).toBe('');

    const found = await videoRepository.findOneBy({ id: session.videoId });
    expect(found).toBeNull();

    const putAfterAbort = await fetch(session.parts[0].uploadUrl, {
      method: 'PUT',
      body: Buffer.alloc(1024, 0x22),
    });
    expect(putAfterAbort.status).toBeGreaterThanOrEqual(400);
    const xmlText = await putAfterAbort.text();
    expect(xmlText).toContain('NoSuchUpload');
  });

  it('rejeita-sem-token-e-nao-dono', async () => {
    const ownerToken = await registerAndLogin();
    const nonOwnerToken = await registerAndLogin();
    const session = await initDraftUpload(ownerToken);

    await request(app.getHttpServer())
      .delete(`/videos/${session.videoId}/upload`)
      .expect(401);

    const forbiddenRes = await request(app.getHttpServer())
      .delete(`/videos/${session.videoId}/upload`)
      .set('Authorization', `Bearer ${nonOwnerToken}`)
      .expect(403);

    expect((forbiddenRes.body as ErrorBody).error).toBe('VIDEO_FORBIDDEN');
    expect(
      await videoRepository.findOneBy({ id: session.videoId }),
    ).not.toBeNull();
  });

  it('rejeita-id-invalido-e-video-inexistente', async () => {
    const ownerToken = await registerAndLogin();

    const invalidIdRes = await request(app.getHttpServer())
      .delete('/videos/not-a-uuid/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(400);
    expect((invalidIdRes.body as ErrorBody).error).toBe('VALIDATION_ERROR');

    const notFoundRes = await request(app.getHttpServer())
      .delete(`/videos/${randomUUID()}/upload`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(404);
    expect((notFoundRes.body as ErrorBody).error).toBe('VIDEO_NOT_FOUND');
  });

  it('rejeita-video-fora-de-draft', async () => {
    const ownerToken = await registerAndLogin();
    const session = await initDraftUpload(ownerToken);

    await videoRepository.update(
      { id: session.videoId },
      { status: VideoStatus.READY },
    );

    const invalidStateRes = await request(app.getHttpServer())
      .delete(`/videos/${session.videoId}/upload`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(409);

    expect((invalidStateRes.body as ErrorBody).error).toBe(
      'INVALID_VIDEO_STATE',
    );
  });
});
