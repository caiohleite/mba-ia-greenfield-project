# AGENTS.md

## Project Overview

StreamTube — a video sharing platform (YouTube-like). Users can upload, manage, and publish videos. Anonymous users can watch freely; social features (comments, subscriptions, likes) require authentication.

More info in the project overview: [docs/project-plan.md](docs/project-plan.md)

## Repository Structure

This is a monorepo with three main areas:

- `nestjs-project/` — Backend API and standalone Video Worker (NestJS 11, TypeScript, Express, TypeORM/PostgreSQL 17, AWS SDK v3 S3/MinIO, BullMQ/Redis, FFmpeg). Contains modules `auth/`, `users/`, `channels/`, `mail/`, `storage/`, `videos/`, `worker/`, `swagger/`, `common/`, `config/`, and `database/`.
- `next-frontend/` — Frontend web application (Next.js, React, Tailwind CSS) covering Phases 01–02 authentication screens (video management and playback UI belong to Phases 04–05).
- `docs/` — Project documentation, architecture diagrams (`docs/diagrams/`), technical decisions (`docs/decisions/`), and phase implementation plans (`docs/phases/`).

## Architecture (C4 Container Diagram)

See `docs/diagrams/software-arch.mermaid` for the full diagram. Key containers:

- **Frontend** (Next.js) → calls API via REST, streams media
- **API** (Nest.js) → business rules, auth, reads/writes DB, orchestrates S3 multipart uploads and streams from storage, publishes jobs to queue, sends emails
- **Video Worker** (FFmpeg) → standalone NestJS worker (`src/worker.main.ts`) consuming `video-processing` jobs from Redis/BullMQ, extracting metadata (`ffprobe`) and thumbnails (`ffmpeg`), updating DB and storage
- **Database** (PostgreSQL 17) → `users`, `channels`, `refresh_tokens`, `verification_tokens`, `videos`
- **Object Storage** (S3/MinIO) → bucket `streamtube` storing video files (`videos/{channelId}/{videoId}/source.{ext}`) and thumbnails (`thumbnails/{channelId}/{videoId}/thumb.jpg`)
- **Message Queue** (Redis / BullMQ) → `video-processing` background job queue (`process-video` jobs)
- **Email Service** (SMTP / Mailpit) → account confirmation and password recovery

## Video Upload & Processing (Phase 03)

Implemented in `nestjs-project/` across `src/storage/`, `src/videos/`, `src/worker/`, `src/worker.main.ts`, `src/config/{storage,queue,videos}.config.ts`, and migration `src/database/migrations/1795916702183-CreateVideos.ts`:

- **Direct-to-Storage Multipart Upload (up to 10 GiB):** `POST /videos/uploads` validates MIME type (`video/mp4`, `video/webm`, `video/quicktime`, `video/x-matroska`) and `sizeBytes <= 10737418240` (`VIDEO_MAX_SIZE_BYTES`), pre-registers a `Video` row in `status = 'draft'` with a unique 11-character CSPRNG `short_code` (`[A-Za-z0-9_-]`), opens an S3 Multipart Upload in `StorageService`, and returns presigned `PUT` part URLs so video bytes flow directly from client to S3/MinIO without blocking the API.
- **Resumable Signing & Lifecycle Controls:** `POST /videos/:id/parts/:partNumber/presign` (`@SkipThrottle()`) re-signs individual parts for large resumable uploads; `DELETE /videos/:id/upload` aborts orphan S3 multipart sessions and deletes the `draft` record; `POST /videos/:id/complete` sorts parts by `PartNumber`, finalizes the S3 object, transitions `status` from `'draft'` to `'processing'`, and publishes `process-video` (`{ videoId }`, `jobId: videoId`, `attempts: 3`, exponential backoff `1000ms`) to the `video-processing` BullMQ queue.
- **Asynchronous FFmpeg Worker:** Container `video-worker` runs `NestFactory.createApplicationContext(WorkerModule)` (`npm run start:worker:dev`). `VideoProcessor` generates an internal presigned S3 `GET` URL and invokes `MediaProbeService` (`node:child_process.execFile` without shell): `ffprobe` extracts `duration_seconds`, `width`, `height`, and `video_codec` via HTTP Range requests (without downloading multi-GB files to disk), and `ffmpeg` captures an adaptive frame to `pipe:1` as JPEG, uploading `thumbnails/{channelId}/{videoId}/thumb.jpg` and marking `status = 'ready'`. Invalid/corrupted media raises `UnrecoverableError` and `@OnWorkerEvent('failed')` persists `status = 'failed'` with `error_reason` on terminal failure.
- **Public Metadata, Streaming (`206 Partial Content`), Thumbnail & Download:**
  - `GET /videos/:shortCode` (`@Public()`, `@SkipThrottle()`) — video metadata, status (`draft | processing | ready | failed`), and media URLs (populated when `status === 'ready'`).
  - `GET /videos/:shortCode/stream` (`@Public()`, `@SkipThrottle()`) — non-buffered `StreamableFile` over S3 `GetObjectCommand` supporting RFC 9110 `Range` (`206 Partial Content`, `Accept-Ranges: bytes`, `Content-Range`, `416 VIDEO_RANGE_NOT_SATISFIABLE` with `Content-Range: bytes */<sizeBytes>`, and `200 OK` fallback when `Range` is omitted).
  - `GET /videos/:shortCode/download` (`@Public()`, `@SkipThrottle()`) — non-buffered `StreamableFile` with `Content-Disposition: attachment; filename="<sanitized>"`.
  - `GET /videos/:shortCode/thumbnail` (`@Public()`, `@SkipThrottle()`) — streams `image/jpeg` with `Cache-Control: public, max-age=86400`.

## Docker Networking

This project runs entirely in Docker containers. When configuring connections between services (database, cache, queue, storage, mail, etc.), **always use the Docker Compose service name** as the host — never `localhost` or `127.0.0.1`.

Inside a container, `localhost` refers to the container itself, not the host machine or other containers. Services communicate through the Docker Compose network using their service names (e.g., `db`, `redis`, `minio`, `mailpit`, `nestjs-api`, `video-worker`).

- **Correct:** `DB_HOST=db`, `REDIS_HOST=redis`, `STORAGE_ENDPOINT=http://minio:9000`, `MAIL_HOST=mailpit`
- **Wrong:** `DB_HOST=localhost`

This applies to all environment variables, configuration files, and code that references service hosts.

## Working Principles

- **Single Responsibility:** each module, service, and function should have a clear, focused responsibility. Re-evaluate adherence at every step — when a module starts owning logic or entities that are not its own (e.g., a service creating an entity from another domain), extract it immediately into the proper module instead of deferring to a later corrective task.
- **Type Safety:** Strict TypeScript usage across all layers.
- **Testing:** Strong emphasis on pyramid testing at all levels to ensure reliability and maintainability.
- **Code Quality:** Use ESLint and Prettier for consistent code style. Code reviews should focus on readability, maintainability, and adherence to best practices.
- **Documentation:** Comprehensive docs for architecture, setup, and troubleshooting in `docs/`.

## Definition of Done (Technical)

A change is only considered complete when **all** of the following pass:

1. The relevant test suite passes (unit + integration + e2e affected by the change).
2. The full test suite passes before finishing the task.
3. TypeScript compiles cleanly: `npx tsc --noEmit` exits with code 0. Compilation errors must never be left as debt for future tasks.
4. Lint passes: `npm run lint`.

If any of these fails, the task is not done — fix the underlying issue before declaring completion.

## Git Conventions

- **Main branch:** `main` — never commit directly to it
- Branches: `feature/*`, `bugfix/*`, `hotfix/*`, `docs/*`
- **Commits:** short, descriptive messages focused on the "why" of the change
- **Workflow:** Git Flow conventions. Two long-lived branches:
  - `main` — stable, production-ready code
  - `dev` — integration branch; all feature/bugfix/hotfix branches start from `dev` and merge back into `dev`
  - When `dev` is stable, it is merged into `main`

## Testing Policy

Every change must be tested. During development, run only the tests related to the modified code. Before finishing, always run the full test suite to ensure nothing is broken.

## Scope Limits

- Work on **one feature, fix, or refactoring at a time** — do not mix scopes
- Do not include cosmetic changes (formatting, renaming) alongside functional changes
- If something out of scope comes up during work, note it as a separate task instead of acting on it
- Focus on the defined scope for each task to ensure clarity and maintainability of the codebase.
- If you identify a necessary change that is out of scope, create a new issue or task for it instead of including it in the current work.

## Agent Skill Usage

When working on any task (planning, implementing, debugging, refactoring,
reviewing, etc.), decompose the request into its underlying subtasks and
concerns, then identify which available skills match any of them and activate
those skills.

## Library Documentation Lookup

Before implementing any feature, you MUST use the **context7** MCP tool to look up the relevant library APIs and official documentation.

Always:

- Check the installed library version in the project manifest
- Retrieve the corresponding documentation using context7
- Cross-reference APIs to avoid deprecated or incompatible patterns
- Follow the official documentation over training data

Skip documentation lookup only for trivial operations such as:

- Variable declarations
- Basic control flow
- Simple CRUD using established project patterns

If a library is involved and there is uncertainty, documentation lookup is mandatory.
If the documentation returned does not match the installed version, flag the discrepancy before proceeding.
