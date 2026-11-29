import { VideoRangeNotSatisfiableException } from './exceptions/video.exceptions';
import { parseByteRange } from './range-parser.util';

describe('parseByteRange', () => {
  const totalSize = 2048;

  it('should parse an explicit byte range (bytes=0-1023)', () => {
    const parsed = parseByteRange('bytes=0-1023', totalSize);

    expect(parsed).toEqual({
      start: 0,
      end: 1023,
      contentLength: 1024,
      rangeHeader: 'bytes=0-1023',
      contentRangeHeader: 'bytes 0-1023/2048',
    });
  });

  it('should parse an open-ended range (bytes=500-)', () => {
    const parsed = parseByteRange('bytes=500-', totalSize);

    expect(parsed).toEqual({
      start: 500,
      end: 2047,
      contentLength: 1548,
      rangeHeader: 'bytes=500-2047',
      contentRangeHeader: 'bytes 500-2047/2048',
    });
  });

  it('should parse a suffix range (bytes=-256)', () => {
    const parsed = parseByteRange('bytes=-256', totalSize);

    expect(parsed).toEqual({
      start: 1792,
      end: 2047,
      contentLength: 256,
      rangeHeader: 'bytes=1792-2047',
      contentRangeHeader: 'bytes 1792-2047/2048',
    });
  });

  it('should clamp end to totalSize - 1 when end exceeds file size per RFC 9110', () => {
    const parsed = parseByteRange('bytes=1000-999999', totalSize);

    expect(parsed).toEqual({
      start: 1000,
      end: 2047,
      contentLength: 1048,
      rangeHeader: 'bytes=1000-2047',
      contentRangeHeader: 'bytes 1000-2047/2048',
    });
  });

  it('should throw VideoRangeNotSatisfiableException (416) on malformed headers or out-of-bounds start', () => {
    const invalidInputs = [
      'items=0-100',
      'bytes=-',
      'bytes=-0',
      'bytes=abc-def',
      'bytes=0-10, 20-30',
      'bytes=500-100',
      'bytes=2048-',
      'bytes=2048-3000',
      'bytes=999999999-1000000000',
    ];

    for (const header of invalidInputs) {
      let caught: unknown;
      try {
        parseByteRange(header, totalSize);
      } catch (err: unknown) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(VideoRangeNotSatisfiableException);
      const domainErr = caught as VideoRangeNotSatisfiableException;
      expect(domainErr.httpStatus).toBe(416);
      expect(domainErr.errorCode).toBe('VIDEO_RANGE_NOT_SATISFIABLE');
      expect(domainErr.sizeBytes).toBe(totalSize);
    }
  });
});
