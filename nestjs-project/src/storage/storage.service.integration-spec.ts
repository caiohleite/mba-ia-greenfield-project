import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import storageConfig from '../config/storage.config';
import { StorageModule } from './storage.module';
import { StorageService } from './storage.service';

async function readStreamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(
      Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array),
    );
  }
  return Buffer.concat(chunks);
}

describe('StorageService (integration — real MinIO)', () => {
  let module: TestingModule;
  let storageService: StorageService;
  const createdKeys: string[] = [];

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          load: [storageConfig],
        }),
        StorageModule,
      ],
    }).compile();

    await module.init();
    storageService = module.get(StorageService);
  });

  afterAll(async () => {
    for (const key of createdKeys) {
      try {
        await storageService.deleteObject(key);
      } catch {
        // best-effort cleanup
      }
    }
    await module.close();
  });

  it('should ensure streamtube bucket exists idempotently across repeated onModuleInit calls', async () => {
    await expect(storageService.onModuleInit()).resolves.toBeUndefined();
  });

  it('should complete a multi-part upload via presigned PUT URLs and store the exact concatenated object', async () => {
    const channelId = randomUUID();
    const videoId = randomUUID();
    const key = storageService.buildVideoKey(channelId, videoId, 'mp4');
    createdKeys.push(key);

    // S3/MinIO requires all parts except the final part to be >= 5 MiB (5242880 bytes)
    const part1Bytes = Buffer.alloc(5 * 1024 * 1024, 0x41); // 'A'
    const part2Bytes = Buffer.alloc(64 * 1024, 0x42); // 'B'

    const { uploadId } = await storageService.createMultipartUpload(
      key,
      'video/mp4',
    );
    expect(uploadId).toBeTruthy();

    const url1 = await storageService.presignUploadPart(key, uploadId, 1);
    const url2 = await storageService.presignUploadPart(key, uploadId, 2);

    const res1 = await fetch(url1, { method: 'PUT', body: part1Bytes });
    expect(res1.status).toBe(200);
    const etag1 = res1.headers.get('etag');
    expect(etag1).toBeTruthy();

    const res2 = await fetch(url2, { method: 'PUT', body: part2Bytes });
    expect(res2.status).toBe(200);
    const etag2 = res2.headers.get('etag');
    expect(etag2).toBeTruthy();

    // Pass parts out of order to verify sorting works end-to-end against MinIO
    await storageService.completeMultipartUpload(key, uploadId, [
      { partNumber: 2, etag: etag2! },
      { partNumber: 1, etag: etag1! },
    ]);

    const fullObject = await storageService.getObjectStream(key);
    expect(fullObject.contentLength).toBe(
      part1Bytes.length + part2Bytes.length,
    );
    expect(fullObject.contentType).toBe('video/mp4');
    const downloaded = await readStreamToBuffer(fullObject.stream);
    expect(downloaded.length).toBe(part1Bytes.length + part2Bytes.length);
    expect(downloaded.subarray(0, 16).equals(part1Bytes.subarray(0, 16))).toBe(
      true,
    );
    expect(
      downloaded
        .subarray(part1Bytes.length, part1Bytes.length + 16)
        .equals(part2Bytes.subarray(0, 16)),
    ).toBe(true);
  }, 30000);

  it('should abort an in-progress multipart upload and discard pending parts', async () => {
    const key = storageService.buildVideoKey(randomUUID(), randomUUID(), 'mp4');
    const { uploadId } = await storageService.createMultipartUpload(
      key,
      'video/mp4',
    );

    const url1 = await storageService.presignUploadPart(key, uploadId, 1);
    const partBytes = Buffer.alloc(1024, 0x43);
    const res1 = await fetch(url1, { method: 'PUT', body: partBytes });
    expect(res1.status).toBe(200);
    const etag1 = res1.headers.get('etag') ?? '"invalid"';

    await storageService.abortMultipartUpload(key, uploadId);

    await expect(
      storageService.completeMultipartUpload(key, uploadId, [
        { partNumber: 1, etag: etag1 },
      ]),
    ).rejects.toThrow();
  });

  it('should putObject and read partial byte ranges (Range: bytes=0-63) with O(1) stream and contentRange', async () => {
    const key = storageService.buildThumbnailKey(randomUUID(), randomUUID());
    createdKeys.push(key);

    const payload = Buffer.from(
      Array.from({ length: 256 }, (_, idx) => idx % 256),
    );
    await storageService.putObject(key, payload, 'image/jpeg');

    const partial = await storageService.getObjectStream(key, 'bytes=0-63');
    expect(partial.contentLength).toBe(64);
    expect(partial.contentRange).toBe('bytes 0-63/256');
    expect(partial.acceptRanges).toBe('bytes');

    const slice = await readStreamToBuffer(partial.stream);
    expect(slice.length).toBe(64);
    expect(slice.equals(payload.subarray(0, 64))).toBe(true);
  });
});
