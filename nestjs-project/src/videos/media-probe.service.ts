import { execFile, type ExecFileException } from 'node:child_process';
import { Injectable } from '@nestjs/common';

export interface ProbedVideoMetadata {
  durationSeconds: number;
  width: number;
  height: number;
  videoCodec: string;
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  duration?: string;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: {
    duration?: string;
  };
}

export class InvalidVideoMediaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidVideoMediaError';
  }
}

const TRANSIENT_NETWORK_PATTERNS = [
  /connection refused/i,
  /connection reset/i,
  /connection timed out/i,
  /timed out/i,
  /name or service not known/i,
  /temporary failure in name resolution/i,
  /server returned 5\d\d/i,
  /network is unreachable/i,
];

@Injectable()
export class MediaProbeService {
  private static readonly COMMAND_TIMEOUT_MS = 60_000;
  private static readonly MAX_PROBE_BUFFER_BYTES = 5 * 1024 * 1024;
  private static readonly MAX_THUMBNAIL_BUFFER_BYTES = 15 * 1024 * 1024;

  computeThumbnailSeekSeconds(durationSeconds: number): number {
    return durationSeconds > 1
      ? Math.min(Math.floor(durationSeconds * 0.1), 5)
      : 0;
  }

  async probeVideo(presignedUrl: string): Promise<ProbedVideoMetadata> {
    const rawJson = await this.execFfprobe(presignedUrl);
    return this.parseProbeOutput(rawJson);
  }

  parseProbeOutput(rawJson: string): ProbedVideoMetadata {
    let parsed: FfprobeOutput;
    try {
      parsed = JSON.parse(rawJson) as FfprobeOutput;
    } catch {
      throw new InvalidVideoMediaError('Failed to parse ffprobe JSON output');
    }

    const videoStream = parsed.streams?.find(
      (stream) => stream.codec_type === 'video',
    );
    if (!videoStream) {
      throw new InvalidVideoMediaError(
        'Uploaded file does not contain a valid video stream',
      );
    }

    const rawDuration = Number(
      parsed.format?.duration ?? videoStream.duration ?? Number.NaN,
    );
    if (!Number.isFinite(rawDuration) || rawDuration <= 0) {
      throw new InvalidVideoMediaError(
        'Uploaded video has missing or non-positive duration',
      );
    }

    const width = videoStream.width ?? 0;
    const height = videoStream.height ?? 0;
    const videoCodec = videoStream.codec_name?.trim() ?? '';

    if (width <= 0 || height <= 0 || videoCodec.length === 0) {
      throw new InvalidVideoMediaError(
        'Uploaded video is missing width, height, or codec metadata',
      );
    }

    return {
      durationSeconds: Math.max(1, Math.round(rawDuration)),
      width,
      height,
      videoCodec,
    };
  }

  async extractThumbnailJpeg(
    presignedUrl: string,
    durationSeconds: number,
  ): Promise<Buffer> {
    const seekSeconds = this.computeThumbnailSeekSeconds(durationSeconds);
    let jpeg = await this.runFfmpegFrameCapture(presignedUrl, seekSeconds);

    if (jpeg.length === 0 && seekSeconds > 0) {
      jpeg = await this.runFfmpegFrameCapture(presignedUrl, 0);
    }

    if (jpeg.length < 3 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
      throw new InvalidVideoMediaError(
        'FFmpeg did not produce a valid JPEG thumbnail buffer',
      );
    }

    return jpeg;
  }

  private execFfprobe(presignedUrl: string): Promise<string> {
    const args = [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      presignedUrl,
    ];

    return new Promise<string>((resolve, reject) => {
      execFile(
        'ffprobe',
        args,
        {
          encoding: 'utf8',
          maxBuffer: MediaProbeService.MAX_PROBE_BUFFER_BYTES,
          timeout: MediaProbeService.COMMAND_TIMEOUT_MS,
          shell: false,
        },
        (error, stdout, stderr) => {
          if (error) {
            reject(this.classifyProcessError('ffprobe', error, stderr));
            return;
          }
          resolve(stdout);
        },
      );
    });
  }

  private runFfmpegFrameCapture(
    presignedUrl: string,
    seekSeconds: number,
  ): Promise<Buffer> {
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      String(seekSeconds),
      '-i',
      presignedUrl,
      '-frames:v',
      '1',
      '-q:v',
      '2',
      '-f',
      'image2pipe',
      '-vcodec',
      'mjpeg',
      'pipe:1',
    ];

    return new Promise<Buffer>((resolve, reject) => {
      execFile(
        'ffmpeg',
        args,
        {
          encoding: 'buffer',
          maxBuffer: MediaProbeService.MAX_THUMBNAIL_BUFFER_BYTES,
          timeout: MediaProbeService.COMMAND_TIMEOUT_MS,
          shell: false,
        },
        (error, stdout, stderr) => {
          if (error) {
            const stderrText = Buffer.isBuffer(stderr)
              ? stderr.toString('utf8')
              : String(stderr ?? '');
            reject(this.classifyProcessError('ffmpeg', error, stderrText));
            return;
          }
          resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout));
        },
      );
    });
  }

  private classifyProcessError(
    binary: 'ffprobe' | 'ffmpeg',
    error: ExecFileException,
    stderr: string,
  ): Error {
    const detail = stderr.trim() || error.message;
    const combined = `${error.message} ${detail}`;

    if (
      error.killed === true ||
      TRANSIENT_NETWORK_PATTERNS.some((pattern) => pattern.test(combined))
    ) {
      return new Error(`Transient ${binary} I/O failure: ${detail}`);
    }

    return new InvalidVideoMediaError(`${binary} rejected media: ${detail}`);
  }
}
