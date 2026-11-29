import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { DomainExceptionFilter } from '../src/common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../src/common/filters/validation-exception.filter';
import { buildSwaggerDocument } from '../src/swagger/swagger-document';

async function createApp(withSwagger: boolean): Promise<INestApplication<App>> {
  const moduleFixture = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleFixture.createNestApplication<INestApplication<App>>();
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

  if (withSwagger) {
    const document = buildSwaggerDocument(app);
    SwaggerModule.setup('api/docs', app, document, {
      customSiteTitle: 'StreamTube API Docs',
      swaggerOptions: { persistAuthorization: true },
    });
  }

  await app.init();
  return app;
}

describe('Swagger endpoints (e2e)', () => {
  describe('when SWAGGER_ENABLED=true', () => {
    let app: INestApplication<App>;

    beforeAll(async () => {
      process.env.SWAGGER_ENABLED = 'true';
      app = await createApp(true);
    });

    afterAll(async () => {
      await app.close();
      delete process.env.SWAGGER_ENABLED;
    });

    it('GET /api/docs returns 200 with HTML containing the custom title', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/docs')
        .expect(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.text).toContain('StreamTube API Docs');
    });

    it('GET /api/docs-json returns 200 with valid OpenAPI JSON including videos tag, endpoints, and DTOs', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/docs-json')
        .expect(200);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      const doc = res.body as Record<string, unknown>;
      expect((doc.info as Record<string, unknown>).title).toBe(
        'StreamTube API',
      );
      expect(
        (doc.components as Record<string, unknown>)?.securitySchemes as Record<
          string,
          unknown
        >,
      ).toMatchObject({
        'access-token': { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      });

      const tags = doc.tags as Array<{ name: string }>;
      expect(tags.some((t) => t.name === 'videos')).toBe(true);

      const paths = doc.paths as Record<
        string,
        Record<string, Record<string, unknown>>
      >;
      expect(paths['/videos/uploads']?.post).toBeDefined();
      expect(
        paths['/videos/{id}/parts/{partNumber}/presign']?.post,
      ).toBeDefined();
      expect(paths['/videos/{id}/complete']?.post).toBeDefined();
      expect(paths['/videos/{id}/upload']?.delete).toBeDefined();
      expect(paths['/videos/{shortCode}']?.get).toBeDefined();
      expect(paths['/videos/{shortCode}/stream']?.get).toBeDefined();
      expect(paths['/videos/{shortCode}/download']?.get).toBeDefined();
      expect(paths['/videos/{shortCode}/thumbnail']?.get).toBeDefined();

      const schemas = (doc.components as Record<string, unknown>)
        .schemas as Record<string, unknown>;
      expect(schemas['ApiErrorEnvelope']).toBeDefined();
      expect(schemas['UploadSessionResponseDto']).toBeDefined();
      expect(schemas['VideoResponseDto']).toBeDefined();
    });

    it('GET /api/docs-yaml returns 200 with YAML content', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/docs-yaml')
        .expect(200);
      expect(res.headers['content-type']).toMatch(/yaml/);
    });
  });

  describe('when SWAGGER_ENABLED is not set', () => {
    let app: INestApplication<App>;

    beforeAll(async () => {
      delete process.env.SWAGGER_ENABLED;
      app = await createApp(false);
    });

    afterAll(async () => {
      await app.close();
    });

    it('GET /api/docs returns 404', async () => {
      await request(app.getHttpServer()).get('/api/docs').expect(404);
    });

    it('GET /api/docs-json returns 404', async () => {
      await request(app.getHttpServer()).get('/api/docs-json').expect(404);
    });

    it('GET /api/docs-yaml returns 404', async () => {
      await request(app.getHttpServer()).get('/api/docs-yaml').expect(404);
    });
  });
});
