import { VideoRangeNotSatisfiableException } from './exceptions/video.exceptions';

export interface ParsedByteRange {
  start: number;
  end: number;
  contentLength: number;
  rangeHeader: string;
  contentRangeHeader: string;
}

const SINGLE_BYTE_RANGE_REGEX = /^bytes=(\d*)-(\d*)$/;

export function parseByteRange(
  rangeHeader: string,
  totalSize: number,
): ParsedByteRange {
  if (!Number.isSafeInteger(totalSize) || totalSize <= 0) {
    throw new VideoRangeNotSatisfiableException(Math.max(0, totalSize));
  }

  const match = SINGLE_BYTE_RANGE_REGEX.exec(rangeHeader.trim());
  if (!match) {
    throw new VideoRangeNotSatisfiableException(totalSize);
  }

  const startStr = match[1] ?? '';
  const endStr = match[2] ?? '';

  if (startStr === '' && endStr === '') {
    throw new VideoRangeNotSatisfiableException(totalSize);
  }

  let start: number;
  let end: number;

  if (startStr === '') {
    const suffixLength = Number(endStr);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      throw new VideoRangeNotSatisfiableException(totalSize);
    }
    start = Math.max(0, totalSize - suffixLength);
    end = totalSize - 1;
  } else if (endStr === '') {
    start = Number(startStr);
    if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) {
      throw new VideoRangeNotSatisfiableException(totalSize);
    }
    end = totalSize - 1;
  } else {
    start = Number(startStr);
    const requestedEnd = Number(endStr);
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(requestedEnd) ||
      start < 0 ||
      start > requestedEnd ||
      start >= totalSize
    ) {
      throw new VideoRangeNotSatisfiableException(totalSize);
    }
    end = Math.min(requestedEnd, totalSize - 1);
  }

  const contentLength = end - start + 1;
  return {
    start,
    end,
    contentLength,
    rangeHeader: `bytes=${start}-${end}`,
    contentRangeHeader: `bytes ${start}-${end}/${totalSize}`,
  };
}
