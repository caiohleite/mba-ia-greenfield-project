import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import storageConfig from '../config/storage.config';
import { StorageModule } from './storage.module';
import { StorageService } from './storage.service';

describe('StorageModule', () => {
  it('should compile DI container and resolve StorageService with global ConfigModule', async () => {
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              storage: {
                endpoint: 'http://minio:9000',
                publicEndpoint: undefined,
                region: 'us-east-1',
                accessKey: 'minioadmin',
                secretKey: 'minioadmin',
                bucket: 'streamtube',
                presignExpiresIn: 3600,
              },
            }),
            storageConfig,
          ],
        }),
        StorageModule,
      ],
    }).compile();

    const service = module.get(StorageService);
    expect(service).toBeInstanceOf(StorageService);
    await module.close();
  });
});
