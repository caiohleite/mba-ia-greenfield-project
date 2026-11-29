import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { exportSpec } from './openapi-export';

describe('exportSpec (integration)', () => {
  const tempDir = join(__dirname, '..', '.tmp-test');
  let outputPath: string;
  let document: Record<string, unknown>;

  beforeAll(async () => {
    mkdirSync(tempDir, { recursive: true });
    outputPath = join(tempDir, `openapi-test-${Date.now()}.json`);
    await exportSpec(outputPath);
    document = JSON.parse(readFileSync(outputPath, 'utf-8')) as Record<
      string,
      unknown
    >;
  }, 30_000);

  afterAll(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('exports a valid OpenAPI 3.x document', () => {
    expect(document.openapi).toMatch(/^3\./);
  });

  it('sets info.title to "StreamTube API"', () => {
    const info = document.info as Record<string, unknown>;
    expect(info.title).toBe('StreamTube API');
  });

  it('sets info.version to "1.0"', () => {
    const info = document.info as Record<string, unknown>;
    expect(info.version).toBe('1.0');
  });

  it('includes access-token Bearer security scheme', () => {
    const components = document.components as Record<string, unknown>;
    const schemes = components.securitySchemes as Record<
      string,
      Record<string, unknown>
    >;
    expect(schemes['access-token']).toMatchObject({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });
  });

  it('includes non-empty components.schemas from DTO inference', () => {
    const components = document.components as Record<string, unknown>;
    const schemas = components.schemas as Record<string, unknown>;
    expect(Object.keys(schemas).length).toBeGreaterThan(0);
  });

  it('includes ApiErrorEnvelope schema with expected properties', () => {
    const components = document.components as Record<string, unknown>;
    const schemas = components.schemas as Record<
      string,
      Record<string, unknown>
    >;
    expect(schemas['ApiErrorEnvelope']).toBeDefined();
    const props = schemas['ApiErrorEnvelope']?.properties as Record<
      string,
      unknown
    >;
    expect(props).toHaveProperty('statusCode');
    expect(props).toHaveProperty('error');
    expect(props).toHaveProperty('message');
    expect(props).toHaveProperty('code');
  });

  it('has at least one path with a 401 response referencing ApiErrorEnvelope', () => {
    const paths = document.paths as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const apiErrorRef = '#/components/schemas/ApiErrorEnvelope';

    const hasRef = Object.values(paths).some((methods) =>
      Object.values(methods).some((operation) => {
        const responses = operation.responses as Record<
          string,
          Record<string, unknown>
        >;
        const r401 = responses?.['401'];
        if (!r401) return false;
        const content = r401.content as Record<string, Record<string, unknown>>;
        const jsonContent = content?.['application/json'];
        const schema = jsonContent?.schema as Record<string, unknown>;
        return schema?.['$ref'] === apiErrorRef;
      }),
    );

    expect(hasRef).toBe(true);
  });

  it('protected auth endpoints include access-token security requirement', () => {
    const paths = document.paths as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const protectedPaths = [
      { path: '/auth/logout', method: 'post' },
      { path: '/auth/me', method: 'get' },
    ];

    for (const { path, method } of protectedPaths) {
      const operation = paths[path]?.[method];
      expect(operation).toBeDefined();
      const security = operation?.security as Array<Record<string, unknown>>;
      expect(security).toBeDefined();
      expect(security.some((req) => 'access-token' in req)).toBe(true);
    }
  });

  it('all auth endpoints have a non-empty summary', () => {
    const paths = document.paths as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const authPaths = Object.entries(paths).filter(([p]) =>
      p.startsWith('/auth/'),
    );

    expect(authPaths.length).toBeGreaterThan(0);

    for (const [, methods] of authPaths) {
      for (const operation of Object.values(methods)) {
        expect(typeof operation.summary).toBe('string');
        expect((operation.summary as string).length).toBeGreaterThan(0);
      }
    }
  });

  it('documents all 8 Phase 03 /videos/* operations, DTO schemas, tag, and Bearer auth boundaries', () => {
    const tags = document.tags as Array<{ name: string }>;
    expect(tags.some((t) => t.name === 'videos')).toBe(true);

    const paths = document.paths as Record<
      string,
      Record<string, Record<string, unknown>>
    >;

    const protectedVideoOps = [
      { path: '/videos/uploads', method: 'post', successStatus: '201' },
      {
        path: '/videos/{id}/parts/{partNumber}/presign',
        method: 'post',
        successStatus: '200',
      },
      { path: '/videos/{id}/complete', method: 'post', successStatus: '200' },
      { path: '/videos/{id}/upload', method: 'delete', successStatus: '204' },
    ];

    for (const { path, method, successStatus } of protectedVideoOps) {
      const operation = paths[path]?.[method];
      expect(operation).toBeDefined();
      const responses = operation?.responses as Record<string, unknown>;
      expect(responses[successStatus]).toBeDefined();
      const security = operation?.security as Array<Record<string, unknown>>;
      expect(security).toBeDefined();
      expect(security.some((req) => 'access-token' in req)).toBe(true);
    }

    const publicVideoOps = [
      { path: '/videos/{shortCode}', method: 'get', successStatus: '200' },
      {
        path: '/videos/{shortCode}/stream',
        method: 'get',
        successStatus: '206',
      },
      {
        path: '/videos/{shortCode}/download',
        method: 'get',
        successStatus: '200',
      },
      {
        path: '/videos/{shortCode}/thumbnail',
        method: 'get',
        successStatus: '200',
      },
    ];

    for (const { path, method, successStatus } of publicVideoOps) {
      const operation = paths[path]?.[method];
      expect(operation).toBeDefined();
      const responses = operation?.responses as Record<string, unknown>;
      expect(responses[successStatus]).toBeDefined();
      expect(operation?.security).toBeUndefined();
    }

    const components = document.components as Record<string, unknown>;
    const schemas = components.schemas as Record<string, unknown>;
    const expectedVideoDtos = [
      'InitiateUploadDto',
      'CompleteUploadDto',
      'UploadSessionResponseDto',
      'UploadPartUrlDto',
      'PresignedPartResponseDto',
      'CompleteUploadResponseDto',
      'VideoResponseDto',
    ];
    for (const dtoName of expectedVideoDtos) {
      expect(schemas[dtoName]).toBeDefined();
    }
  });

  it('keeps committed nestjs-project/openapi.json synchronized with current code', () => {
    const committedPath = join(__dirname, '..', 'openapi.json');
    const committedDoc = JSON.parse(
      readFileSync(committedPath, 'utf-8'),
    ) as Record<string, unknown>;
    expect(committedDoc).toEqual(document);
  });
});
