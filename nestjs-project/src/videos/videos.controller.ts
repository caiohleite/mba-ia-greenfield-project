import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiExtraModels,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import type { JwtPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { CompleteUploadDto } from './dto/complete-upload.dto';
import { InitiateUploadDto } from './dto/initiate-upload.dto';
import { PresignPartParamsDto } from './dto/presign-part-params.dto';
import { PresignedPartResponseDto } from './dto/presigned-part-response.dto';
import { UploadSessionResponseDto } from './dto/upload-session-response.dto';
import {
  CompleteUploadResponseDto,
  VideoResponseDto,
} from './dto/video-response.dto';
import { VideosService } from './videos.service';

@ApiTags('videos')
@ApiExtraModels(ApiErrorEnvelope)
@Controller('videos')
export class VideosController {
  constructor(private readonly videosService: VideosService) {}

  @Post('uploads')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Initiate multipart video upload',
    description:
      'Pre-registers the video as a draft with a unique shortCode and opens a direct S3/MinIO multipart upload session supporting files up to 10 GiB.',
  })
  @ApiResponse({
    status: 201,
    description: 'Draft video pre-registered and multipart upload URLs issued',
    type: UploadSessionResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Request payload validation failed',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 401,
    description: 'Missing, invalid, or expired access token',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 404,
    description: 'Authenticated user does not own a channel',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 413,
    description: 'Video size exceeds the 10 GiB limit',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 415,
    description: 'Unsupported video container MIME type',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async initiateUpload(
    @CurrentUser() user: JwtPayload,
    @Body() dto: InitiateUploadDto,
  ): Promise<UploadSessionResponseDto> {
    return this.videosService.initiateUpload(user.sub, dto);
  }

  @Post(':id/parts/:partNumber/presign')
  @HttpCode(HttpStatus.OK)
  @SkipThrottle()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Re-sign a multipart upload part URL',
    description:
      'Generates a fresh presigned S3 PUT URL for a specific part of an active draft multipart upload.',
  })
  @ApiParam({
    name: 'id',
    description: 'Draft video UUID',
    format: 'uuid',
  })
  @ApiParam({
    name: 'partNumber',
    description: '1-based multipart part number (1..10000)',
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description: 'Presigned upload URL generated for the requested part',
    type: PresignedPartResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid video UUID or out-of-range partNumber',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 401,
    description: 'Missing, invalid, or expired access token',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 403,
    description: 'Video belongs to another user channel',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 409,
    description: 'Video is no longer in draft state',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async presignPart(
    @CurrentUser() user: JwtPayload,
    @Param() params: PresignPartParamsDto,
  ): Promise<PresignedPartResponseDto> {
    return this.videosService.presignPart(
      user.sub,
      params.id,
      params.partNumber,
    );
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Complete multipart video upload',
    description:
      'Finalizes the S3/MinIO multipart upload, transitions the video from draft to processing, and enqueues background metadata/thumbnail extraction.',
  })
  @ApiParam({
    name: 'id',
    description: 'Draft video UUID',
    format: 'uuid',
  })
  @ApiResponse({
    status: 200,
    description:
      'Multipart upload finalized and asynchronous processing queued',
    type: CompleteUploadResponseDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Payload validation failed or S3/MinIO rejected multipart assembly',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 401,
    description: 'Missing, invalid, or expired access token',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 403,
    description: 'Video belongs to another user channel',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 409,
    description: 'Video is no longer in draft state',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async completeUpload(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteUploadDto,
  ): Promise<CompleteUploadResponseDto> {
    return this.videosService.completeUpload(user.sub, id, dto);
  }

  @Delete(':id/upload')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Abort an in-progress multipart video upload',
    description:
      'Aborts the S3/MinIO multipart upload session to discard orphan parts and removes the incomplete draft video record.',
  })
  @ApiParam({
    name: 'id',
    description: 'Draft video UUID',
    format: 'uuid',
  })
  @ApiResponse({
    status: 204,
    description: 'Multipart upload aborted and draft video removed',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid video UUID',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 401,
    description: 'Missing, invalid, or expired access token',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 403,
    description: 'Video belongs to another user channel',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 409,
    description: 'Video is no longer in draft state',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async abortUpload(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.videosService.abortUpload(user.sub, id);
  }

  @Public()
  @SkipThrottle()
  @Get(':shortCode')
  @ApiOperation({
    summary: 'Get video metadata and unique playback URLs by shortCode',
    description:
      'Returns public metadata, current lifecycle status, and playback/download/thumbnail URLs (when ready) for a video.',
  })
  @ApiParam({
    name: 'shortCode',
    description: 'Unique 11-character URL-safe video identifier',
    example: 'dQw4w9WgXcQ',
  })
  @ApiResponse({
    status: 200,
    description: 'Video metadata and media URLs',
    type: VideoResponseDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found for the given shortCode',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async findByShortCode(
    @Param('shortCode') shortCode: string,
  ): Promise<VideoResponseDto> {
    return this.videosService.findByShortCode(shortCode);
  }

  @Public()
  @SkipThrottle()
  @Get(':shortCode/stream')
  @ApiOperation({
    summary: 'Stream video progressively via HTTP Range (206 Partial Content)',
    description:
      'Streams requested byte ranges directly from S3/MinIO without buffering the video in memory, supporting progressive playback and scrubbing.',
  })
  @ApiParam({
    name: 'shortCode',
    description: 'Unique 11-character URL-safe video identifier',
    example: 'dQw4w9WgXcQ',
  })
  @ApiHeader({
    name: 'Range',
    required: false,
    description:
      'Optional RFC 9110 single byte-range header (e.g. "bytes=0-1048575")',
  })
  @ApiResponse({
    status: 206,
    description: 'Partial byte-range stream (206 Partial Content)',
    content: {
      'video/*': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Full video stream when no Range header is sent',
    content: {
      'video/*': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 409,
    description: 'Video is not ready for streaming',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 416,
    description: 'Requested byte range is invalid or out of bounds',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async streamVideo(
    @Param('shortCode') shortCode: string,
    @Headers('range') rangeHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const streamResult = await this.videosService.openVideoStream(
      shortCode,
      rangeHeader,
    );

    res.setHeader('Accept-Ranges', streamResult.acceptRanges);
    if (streamResult.isPartial && streamResult.contentRange) {
      res.status(HttpStatus.PARTIAL_CONTENT);
      res.setHeader('Content-Range', streamResult.contentRange);
    } else {
      res.status(HttpStatus.OK);
    }

    return new StreamableFile(streamResult.stream, {
      type: streamResult.mimeType,
      length: streamResult.contentLength,
    });
  }

  @Public()
  @SkipThrottle()
  @Get(':shortCode/download')
  @ApiOperation({
    summary: 'Download original video file as attachment',
    description:
      'Streams the original video file from S3/MinIO with Content-Disposition: attachment without buffering in memory.',
  })
  @ApiParam({
    name: 'shortCode',
    description: 'Unique 11-character URL-safe video identifier',
    example: 'dQw4w9WgXcQ',
  })
  @ApiResponse({
    status: 200,
    description: 'Video file attachment stream',
    content: {
      'video/*': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 409,
    description: 'Video is not ready for download',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async downloadVideo(
    @Param('shortCode') shortCode: string,
  ): Promise<StreamableFile> {
    const downloadResult =
      await this.videosService.openVideoDownload(shortCode);
    return new StreamableFile(downloadResult.stream, {
      type: downloadResult.mimeType,
      length: downloadResult.contentLength,
      disposition: downloadResult.contentDisposition,
    });
  }

  @Public()
  @SkipThrottle()
  @Get(':shortCode/thumbnail')
  @ApiOperation({
    summary: 'Serve auto-generated video JPEG thumbnail',
    description:
      'Streams the JPEG thumbnail frame extracted automatically by the video worker, with public caching headers.',
  })
  @ApiParam({
    name: 'shortCode',
    description: 'Unique 11-character URL-safe video identifier',
    example: 'dQw4w9WgXcQ',
  })
  @ApiResponse({
    status: 200,
    description: 'JPEG thumbnail image stream',
    content: {
      'image/jpeg': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiResponse({
    status: 404,
    description: 'Video or thumbnail not found',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 409,
    description: 'Video is not ready',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async getThumbnail(
    @Param('shortCode') shortCode: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const thumbResult = await this.videosService.openThumbnailStream(shortCode);
    res.setHeader('Cache-Control', thumbResult.cacheControl);

    return new StreamableFile(thumbResult.stream, {
      type: thumbResult.contentType,
      ...(thumbResult.contentLength !== undefined
        ? { length: thumbResult.contentLength }
        : {}),
    });
  }
}
