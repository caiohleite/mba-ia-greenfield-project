import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { RefreshToken } from '../../auth/entities/refresh-token.entity';
import { VerificationToken } from '../../auth/entities/verification-token.entity';
import { Channel } from '../../channels/entities/channel.entity';
import {
  cleanAllTables,
  createTestDataSource,
} from '../../test/create-test-data-source';
import { User } from '../../users/entities/user.entity';
import { VideoStatus } from './video-status.enum';
import { Video } from './video.entity';

const ALL_ENTITIES = [User, Channel, RefreshToken, VerificationToken, Video];

describe('Video entity (integration)', () => {
  let dataSource: DataSource;
  let userRepository: Repository<User>;
  let channelRepository: Repository<Channel>;
  let videoRepository: Repository<Video>;

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    userRepository = dataSource.getRepository(User);
    channelRepository = dataSource.getRepository(Channel);
    videoRepository = dataSource.getRepository(Video);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
  });

  let counter = 0;
  async function createChannel(): Promise<Channel> {
    const idx = ++counter;
    const user = await userRepository.save(
      userRepository.create({
        email: `video_entity_user_${idx}@example.com`,
        password: 'hashed_password',
      }),
    );
    return channelRepository.save(
      channelRepository.create({
        name: `Channel ${idx}`,
        nickname: `video_chan_${idx}`,
        user_id: user.id,
      }),
    );
  }

  it('should default status to draft and omit upload_id in default queries (select: false)', async () => {
    const channel = await createChannel();

    const created = await videoRepository.save(
      videoRepository.create({
        channel_id: channel.id,
        short_code: 'dEfAuLt1234',
        title: 'Draft Video',
        original_filename: 'sample.mp4',
        mime_type: 'video/mp4',
        size_bytes: '5242880',
        storage_key: `videos/${channel.id}/v1/source.mp4`,
        upload_id: 'multipart-upload-secret-id',
      }),
    );

    const foundDefault = await videoRepository.findOneBy({ id: created.id });
    expect(foundDefault).not.toBeNull();
    expect(foundDefault?.status).toBe(VideoStatus.DRAFT);
    expect(foundDefault?.upload_id).toBeUndefined();

    const foundWithUploadId = await videoRepository
      .createQueryBuilder('video')
      .addSelect('video.upload_id')
      .where('video.id = :id', { id: created.id })
      .getOne();

    expect(foundWithUploadId?.upload_id).toBe('multipart-upload-secret-id');
  });

  it('should enforce unique constraint (23505) on short_code', async () => {
    const channel = await createChannel();

    await videoRepository.save(
      videoRepository.create({
        channel_id: channel.id,
        short_code: 'uNiQuEcOdE1',
        title: 'First',
        original_filename: 'one.mp4',
        mime_type: 'video/mp4',
        size_bytes: '1024',
        storage_key: `videos/${channel.id}/v1/source.mp4`,
      }),
    );

    let caughtError: unknown;
    try {
      await videoRepository.save(
        videoRepository.create({
          channel_id: channel.id,
          short_code: 'uNiQuEcOdE1',
          title: 'Duplicate',
          original_filename: 'two.mp4',
          mime_type: 'video/mp4',
          size_bytes: '2048',
          storage_key: `videos/${channel.id}/v2/source.mp4`,
        }),
      );
    } catch (err: unknown) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(QueryFailedError);
    expect(
      (caughtError as { driverError?: { code?: string } }).driverError?.code,
    ).toBe('23505');
  });

  it('should preserve exact 10 GiB (10737418240) value in bigint size_bytes column', async () => {
    const channel = await createChannel();

    const saved = await videoRepository.save(
      videoRepository.create({
        channel_id: channel.id,
        short_code: 'tEnGiB10240',
        title: '10 GiB 4K Recording',
        original_filename: '4k-master.mp4',
        mime_type: 'video/mp4',
        size_bytes: '10737418240',
        storage_key: `videos/${channel.id}/v-10g/source.mp4`,
      }),
    );

    const reloaded = await videoRepository.findOneBy({ id: saved.id });
    expect(reloaded?.size_bytes).toBe('10737418240');
  });

  it('should delete videos in cascade when their parent Channel is removed', async () => {
    const channel = await createChannel();

    const saved = await videoRepository.save(
      videoRepository.create({
        channel_id: channel.id,
        short_code: 'cAsCaDe9999',
        title: 'Cascade Video',
        original_filename: 'cascade.mp4',
        mime_type: 'video/mp4',
        size_bytes: '4096',
        storage_key: `videos/${channel.id}/v-cas/source.mp4`,
      }),
    );

    await channelRepository.delete({ id: channel.id });

    const remaining = await videoRepository.findOneBy({ id: saved.id });
    expect(remaining).toBeNull();
  });
});
