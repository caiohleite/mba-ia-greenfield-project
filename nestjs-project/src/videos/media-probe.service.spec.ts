import {
  InvalidVideoMediaError,
  MediaProbeService,
} from './media-probe.service';

describe('MediaProbeService (unit)', () => {
  let service: MediaProbeService;

  beforeEach(() => {
    service = new MediaProbeService();
  });

  it('should compute adaptive thumbnail seek seconds (duration > 1 ? min(floor(duration * 0.1), 5) : 0)', () => {
    expect(service.computeThumbnailSeekSeconds(0.8)).toBe(0);
    expect(service.computeThumbnailSeekSeconds(1)).toBe(0);
    expect(service.computeThumbnailSeekSeconds(5)).toBe(0);
    expect(service.computeThumbnailSeekSeconds(15)).toBe(1);
    expect(service.computeThumbnailSeekSeconds(39)).toBe(3);
    expect(service.computeThumbnailSeekSeconds(120)).toBe(5);
  });

  it('should parse valid ffprobe JSON output and extract durationSeconds, width, height, and videoCodec', () => {
    const raw = JSON.stringify({
      streams: [
        { codec_type: 'audio', codec_name: 'aac' },
        {
          codec_type: 'video',
          codec_name: 'h264',
          width: 1920,
          height: 1080,
        },
      ],
      format: {
        duration: '42.6',
      },
    });

    expect(service.parseProbeOutput(raw)).toEqual({
      durationSeconds: 43,
      width: 1920,
      height: 1080,
      videoCodec: 'h264',
    });
  });

  it('should throw InvalidVideoMediaError when JSON is malformed, has no video stream, or has non-positive duration', () => {
    expect(() => service.parseProbeOutput('{bad-json')).toThrow(
      InvalidVideoMediaError,
    );

    const audioOnly = JSON.stringify({
      streams: [{ codec_type: 'audio', codec_name: 'mp3' }],
      format: { duration: '10.0' },
    });
    expect(() => service.parseProbeOutput(audioOnly)).toThrow(
      InvalidVideoMediaError,
    );

    const zeroDuration = JSON.stringify({
      streams: [
        {
          codec_type: 'video',
          codec_name: 'h264',
          width: 640,
          height: 360,
        },
      ],
      format: { duration: '0' },
    });
    expect(() => service.parseProbeOutput(zeroDuration)).toThrow(
      InvalidVideoMediaError,
    );
  });
});
