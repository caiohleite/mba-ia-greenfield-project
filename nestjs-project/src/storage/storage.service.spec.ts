import {
  CompleteMultipartUploadCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import type { ConfigType } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import storageConfig from '../config/storage.config';
import { StorageService } from './storage.service';

describe('StorageService (unit)', () => {
  let module: TestingModule;
  let service: StorageService;

  const testConfig: ConfigType<typeof storageConfig> = {
    endpoint: 'http://minio:9000',
    publicEndpoint: 'https://storage.streamtube.example.com',
    region: 'us-east-1',
    accessKey: 'test-access-key',
    secretKey: 'test-secret-key',
    bucket: 'streamtube',
    presignExpiresIn: 1800,
  };

  beforeEach(async () => {
    module = await Test.createTestingModule({
      providers: [
        StorageService,
        {
          provide: storageConfig.KEY,
          useValue: testConfig,
        },
      ],
    }).compile();

    service = module.get(StorageService);
  });

  afterEach(async () => {
    await module.close();
  });

  it('should format deterministic video and thumbnail storage keys', () => {
    expect(service.buildVideoKey('chan-1', 'vid-1', 'mp4')).toBe(
      'videos/chan-1/vid-1/source.mp4',
    );
    expect(service.buildVideoKey('chan-1', 'vid-1', '.webm')).toBe(
      'videos/chan-1/vid-1/source.webm',
    );
    expect(service.buildThumbnailKey('chan-1', 'vid-1')).toBe(
      'thumbnails/chan-1/vid-1/thumb.jpg',
    );
  });

  it('should sort parts ascending by PartNumber before sending CompleteMultipartUploadCommand', async () => {
    const internalClient = (service as unknown as { internalClient: S3Client })
      .internalClient;

    const sendSpy = jest.fn<Promise<Record<string, never>>, [unknown]>(() =>
      Promise.resolve({}),
    );
    (internalClient as unknown as { send: typeof sendSpy }).send = sendSpy;

    await service.completeMultipartUpload(
      'videos/chan-1/vid-1/source.mp4',
      'upload-123',
      [
        { partNumber: 3, etag: '"etag-3"' },
        { partNumber: 1, etag: '"etag-1"' },
        { partNumber: 2, etag: '"etag-2"' },
      ],
    );

    expect(sendSpy).toHaveBeenCalledTimes(1);
    const sentCommand = sendSpy.mock
      .calls[0]?.[0] as CompleteMultipartUploadCommand;
    expect(sentCommand).toBeInstanceOf(CompleteMultipartUploadCommand);
    expect(sentCommand.input).toEqual({
      Bucket: 'streamtube',
      Key: 'videos/chan-1/vid-1/source.mp4',
      UploadId: 'upload-123',
      MultipartUpload: {
        Parts: [
          { PartNumber: 1, ETag: '"etag-1"' },
          { PartNumber: 2, ETag: '"etag-2"' },
          { PartNumber: 3, ETag: '"etag-3"' },
        ],
      },
    });
  });

  it('should sign upload part URLs with publicEndpoint and internal probe URLs with internal endpoint', async () => {
    const partUrl = await service.presignUploadPart(
      'videos/chan-1/vid-1/source.mp4',
      'upload-abc',
      1,
    );
    const probeUrl = await service.presignGetObjectInternal(
      'videos/chan-1/vid-1/source.mp4',
    );

    const parsedPartUrl = new URL(partUrl);
    const parsedProbeUrl = new URL(probeUrl);

    expect(parsedPartUrl.origin).toBe('https://storage.streamtube.example.com');
    expect(parsedPartUrl.pathname).toBe(
      '/streamtube/videos/chan-1/vid-1/source.mp4',
    );
    expect(parsedPartUrl.searchParams.get('uploadId')).toBe('upload-abc');
    expect(parsedPartUrl.searchParams.get('partNumber')).toBe('1');
    expect(parsedPartUrl.searchParams.get('X-Amz-Expires')).toBe('1800');

    expect(parsedProbeUrl.origin).toBe('http://minio:9000');
    expect(parsedProbeUrl.pathname).toBe(
      '/streamtube/videos/chan-1/vid-1/source.mp4',
    );
    expect(parsedProbeUrl.searchParams.get('X-Amz-Expires')).toBe('900');
  });
});
