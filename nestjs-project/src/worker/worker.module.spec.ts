import { Test } from '@nestjs/testing';
import { MediaProbeService } from '../videos/media-probe.service';
import { VideoProcessor } from './video.processor';
import { WorkerModule } from './worker.module';

describe('WorkerModule', () => {
  it('should compile standalone worker DI container and resolve VideoProcessor and MediaProbeService', async () => {
    const module = await Test.createTestingModule({
      imports: [WorkerModule],
    }).compile();

    expect(module.get(VideoProcessor)).toBeInstanceOf(VideoProcessor);
    expect(module.get(MediaProbeService)).toBeInstanceOf(MediaProbeService);
    await module.close();
  }, 30000);
});
