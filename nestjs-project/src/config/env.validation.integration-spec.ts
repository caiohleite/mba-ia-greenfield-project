import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { envValidationSchema } from './env.validation';
import queueConfig from './queue.config';
import storageConfig from './storage.config';
import videosConfig from './videos.config';

const requiredEnv: Record<string, string> = {
  DB_USERNAME: 'user',
  DB_PASSWORD: 'pass',
  DB_NAME: 'db',
  JWT_SECRET: 'secret',
  JWT_REFRESH_SECRET: 'refresh-secret',
  STORAGE_ACCESS_KEY: 'minioadmin',
  STORAGE_SECRET_KEY: 'minioadmin',
};

interface ValidatedEnv {
  SWAGGER_ENABLED: string;
  STORAGE_ENDPOINT: string;
  STORAGE_PUBLIC_ENDPOINT?: string;
  STORAGE_REGION: string;
  STORAGE_ACCESS_KEY: string;
  STORAGE_SECRET_KEY: string;
  STORAGE_BUCKET: string;
  STORAGE_PRESIGN_EXPIRES_IN: number;
  REDIS_HOST: string;
  REDIS_PORT: number;
  VIDEO_MAX_SIZE_BYTES: number;
  VIDEO_MULTIPART_PART_SIZE_BYTES: number;
}

const validate = (
  env: Record<string, string | undefined>,
  base: Record<string, string> = requiredEnv,
) => {
  const merged: Record<string, string> = { ...base };
  for (const [key, val] of Object.entries(env)) {
    if (val === undefined) {
      delete merged[key];
    } else {
      merged[key] = val;
    }
  }
  return envValidationSchema.validate(merged, {
    allowUnknown: true,
    abortEarly: false,
  }) as { value: ValidatedEnv; error?: Error };
};

describe('envValidationSchema — SWAGGER_ENABLED', () => {
  it('should reject SWAGGER_ENABLED with an invalid value', () => {
    const { error } = validate({ SWAGGER_ENABLED: 'invalid' });
    expect(error).toBeDefined();
    expect(error?.message).toContain('SWAGGER_ENABLED');
  });

  it('should accept SWAGGER_ENABLED=true', () => {
    const { error } = validate({ SWAGGER_ENABLED: 'true' });
    expect(error).toBeUndefined();
  });

  it('should accept SWAGGER_ENABLED=false', () => {
    const { error } = validate({ SWAGGER_ENABLED: 'false' });
    expect(error).toBeUndefined();
  });

  it('should apply default false when SWAGGER_ENABLED is not set', () => {
    const { value, error } = validate({});
    expect(error).toBeUndefined();
    expect(value.SWAGGER_ENABLED).toBe('false');
  });
});

describe('envValidationSchema — Storage, Redis & Videos (Phase 03)', () => {
  it('should apply defaults for Storage, Redis, and Videos when optional variables are omitted', () => {
    const { value, error } = validate({});

    expect(error).toBeUndefined();
    expect(value.STORAGE_ENDPOINT).toBe('http://minio:9000');
    expect(value.STORAGE_REGION).toBe('us-east-1');
    expect(value.STORAGE_BUCKET).toBe('streamtube');
    expect(value.STORAGE_PRESIGN_EXPIRES_IN).toBe(3600);
    expect(value.REDIS_HOST).toBe('redis');
    expect(value.REDIS_PORT).toBe(6379);
    expect(value.VIDEO_MAX_SIZE_BYTES).toBe(10737418240);
    expect(value.VIDEO_MULTIPART_PART_SIZE_BYTES).toBe(10485760);
  });

  it('should accept explicit valid values including optional STORAGE_PUBLIC_ENDPOINT', () => {
    const { value, error } = validate({
      STORAGE_ENDPOINT: 'http://minio:9000',
      STORAGE_PUBLIC_ENDPOINT: 'https://cdn.streamtube.local',
      STORAGE_REGION: 'sa-east-1',
      STORAGE_BUCKET: 'custom-bucket',
      STORAGE_PRESIGN_EXPIRES_IN: '1800',
      REDIS_HOST: 'redis',
      REDIS_PORT: '6380',
      VIDEO_MAX_SIZE_BYTES: '5368709120',
      VIDEO_MULTIPART_PART_SIZE_BYTES: '5242880',
    });

    expect(error).toBeUndefined();
    expect(value.STORAGE_PUBLIC_ENDPOINT).toBe('https://cdn.streamtube.local');
    expect(value.STORAGE_REGION).toBe('sa-east-1');
    expect(value.STORAGE_BUCKET).toBe('custom-bucket');
    expect(value.STORAGE_PRESIGN_EXPIRES_IN).toBe(1800);
    expect(value.REDIS_PORT).toBe(6380);
    expect(value.VIDEO_MAX_SIZE_BYTES).toBe(5368709120);
    expect(value.VIDEO_MULTIPART_PART_SIZE_BYTES).toBe(5242880);
  });

  it('should reject when STORAGE_ACCESS_KEY or STORAGE_SECRET_KEY is missing', () => {
    const missingAccess = validate({ STORAGE_ACCESS_KEY: undefined });
    expect(missingAccess.error).toBeDefined();
    expect(missingAccess.error?.message).toContain('STORAGE_ACCESS_KEY');

    const missingSecret = validate({ STORAGE_SECRET_KEY: undefined });
    expect(missingSecret.error).toBeDefined();
    expect(missingSecret.error?.message).toContain('STORAGE_SECRET_KEY');
  });

  it('should reject invalid STORAGE_ENDPOINT URI, invalid REDIS_PORT, and non-positive video byte limits', () => {
    const { error } = validate({
      STORAGE_ENDPOINT: 'not-a-uri',
      REDIS_PORT: '70000',
      VIDEO_MAX_SIZE_BYTES: '0',
      VIDEO_MULTIPART_PART_SIZE_BYTES: '-5',
    });

    expect(error).toBeDefined();
    expect(error?.message).toContain('STORAGE_ENDPOINT');
    expect(error?.message).toContain('REDIS_PORT');
    expect(error?.message).toContain('VIDEO_MAX_SIZE_BYTES');
    expect(error?.message).toContain('VIDEO_MULTIPART_PART_SIZE_BYTES');
  });

  it('should fail ConfigModule bootstrap immediately when STORAGE_ACCESS_KEY is absent', async () => {
    const originalAccessKey = process.env.STORAGE_ACCESS_KEY;
    delete process.env.STORAGE_ACCESS_KEY;

    try {
      await expect(
        Test.createTestingModule({
          imports: [
            ConfigModule.forRoot({
              ignoreEnvFile: true,
              load: [storageConfig, queueConfig, videosConfig],
              validationSchema: envValidationSchema,
              validationOptions: { allowUnknown: true, abortEarly: false },
            }),
          ],
        }).compile(),
      ).rejects.toThrow(/STORAGE_ACCESS_KEY/);
    } finally {
      if (originalAccessKey !== undefined) {
        process.env.STORAGE_ACCESS_KEY = originalAccessKey;
      }
    }
  });
});
