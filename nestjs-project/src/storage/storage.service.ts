import { Readable } from 'node:stream';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  type CompletedPart,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import storageConfig from '../config/storage.config';

export interface CompletedUploadPartInput {
  partNumber: number;
  etag: string;
}

export interface StorageObjectStream {
  stream: Readable;
  contentLength: number | undefined;
  contentType: string | undefined;
  contentRange: string | undefined;
  acceptRanges: string;
}

@Injectable()
export class StorageService implements OnModuleInit, OnModuleDestroy {
  private readonly internalClient: S3Client;
  private readonly publicSignerClient: S3Client;

  constructor(
    @Inject(storageConfig.KEY)
    private readonly config: ConfigType<typeof storageConfig>,
  ) {
    const credentials = {
      accessKeyId: this.config.accessKey,
      secretAccessKey: this.config.secretKey,
    };

    this.internalClient = new S3Client({
      endpoint: this.config.endpoint,
      region: this.config.region,
      forcePathStyle: true,
      credentials,
    });

    this.publicSignerClient = new S3Client({
      endpoint: this.config.publicEndpoint ?? this.config.endpoint,
      region: this.config.region,
      forcePathStyle: true,
      credentials,
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.internalClient.send(
        new HeadBucketCommand({ Bucket: this.config.bucket }),
      );
    } catch (error: unknown) {
      if (!this.isBucketMissingError(error)) {
        throw error;
      }

      try {
        await this.internalClient.send(
          new CreateBucketCommand({ Bucket: this.config.bucket }),
        );
      } catch (createError: unknown) {
        if (!this.isBucketAlreadyExistsError(createError)) {
          throw createError;
        }
      }
    }
  }

  onModuleDestroy(): void {
    this.internalClient.destroy();
    this.publicSignerClient.destroy();
  }

  buildVideoKey(channelId: string, videoId: string, ext: string): string {
    const cleanExt = ext.replace(/^\.+/, '');
    return `videos/${channelId}/${videoId}/source.${cleanExt}`;
  }

  buildThumbnailKey(channelId: string, videoId: string): string {
    return `thumbnails/${channelId}/${videoId}/thumb.jpg`;
  }

  getPresignExpiresIn(): number {
    return this.config.presignExpiresIn;
  }

  async createMultipartUpload(
    key: string,
    contentType: string,
  ): Promise<{ uploadId: string }> {
    const output = await this.internalClient.send(
      new CreateMultipartUploadCommand({
        Bucket: this.config.bucket,
        Key: key,
        ContentType: contentType,
      }),
    );

    if (!output.UploadId) {
      throw new Error('S3 CreateMultipartUpload did not return an UploadId');
    }

    return { uploadId: output.UploadId };
  }

  async presignUploadPart(
    key: string,
    uploadId: string,
    partNumber: number,
    expiresIn?: number,
  ): Promise<string> {
    return getSignedUrl(
      this.publicSignerClient,
      new UploadPartCommand({
        Bucket: this.config.bucket,
        Key: key,
        UploadId: uploadId,
        PartNumber: partNumber,
      }),
      { expiresIn: expiresIn ?? this.config.presignExpiresIn },
    );
  }

  async completeMultipartUpload(
    key: string,
    uploadId: string,
    parts: ReadonlyArray<CompletedUploadPartInput>,
  ): Promise<void> {
    const sortedParts: CompletedPart[] = [...parts]
      .sort((a, b) => a.partNumber - b.partNumber)
      .map((part) => ({
        PartNumber: part.partNumber,
        ETag: part.etag,
      }));

    await this.internalClient.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.config.bucket,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: { Parts: sortedParts },
      }),
    );
  }

  async abortMultipartUpload(key: string, uploadId: string): Promise<void> {
    await this.internalClient.send(
      new AbortMultipartUploadCommand({
        Bucket: this.config.bucket,
        Key: key,
        UploadId: uploadId,
      }),
    );
  }

  async putObject(
    key: string,
    body: Buffer | Uint8Array | string,
    contentType: string,
  ): Promise<void> {
    await this.internalClient.send(
      new PutObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async deleteObject(key: string): Promise<void> {
    await this.internalClient.send(
      new DeleteObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
      }),
    );
  }

  async presignGetObjectInternal(
    key: string,
    expiresIn = 900,
  ): Promise<string> {
    return getSignedUrl(
      this.internalClient,
      new GetObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
      }),
      { expiresIn },
    );
  }

  async getObjectStream(
    key: string,
    rangeHeader?: string,
  ): Promise<StorageObjectStream> {
    const output = await this.internalClient.send(
      new GetObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
        ...(rangeHeader ? { Range: rangeHeader } : {}),
      }),
    );

    if (!output.Body) {
      throw new Error(`S3 GetObject returned empty body for key "${key}"`);
    }

    return {
      stream: output.Body as Readable,
      contentLength: output.ContentLength,
      contentType: output.ContentType,
      contentRange: output.ContentRange,
      acceptRanges: output.AcceptRanges ?? 'bytes',
    };
  }

  private isBucketMissingError(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
      return false;
    }
    const candidate = error as {
      name?: string;
      $metadata?: { httpStatusCode?: number };
    };
    return (
      candidate.$metadata?.httpStatusCode === 404 ||
      candidate.name === 'NotFound' ||
      candidate.name === 'NoSuchBucket'
    );
  }

  private isBucketAlreadyExistsError(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
      return false;
    }
    const candidate = error as {
      name?: string;
      $metadata?: { httpStatusCode?: number };
    };
    return (
      candidate.$metadata?.httpStatusCode === 409 ||
      candidate.name === 'BucketAlreadyOwnedByYou' ||
      candidate.name === 'BucketAlreadyExists'
    );
  }
}
