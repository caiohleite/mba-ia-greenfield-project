---
trigger: glob
globs: "nestjs-project/**"
description: "NestJS backend development environment, Docker container commands, Jest test selection, and conventions"
---

# NestJS Project Rules

## Environment Startup Verification

**Default behavior:** starting the environment (`docker compose up -d`) starts the infrastructure services (`db`, `mailpit`, `minio`, `redis`), the background `video-worker`, and the `nestjs-api` dev container (`tail -f /dev/null`) — **never** start the NestJS HTTP application server (`npm run start:dev`) unless the user explicitly asks to run/serve the HTTP server (e.g., "rode o projeto", "suba o servidor", "run the app").

After starting infrastructure, always confirm the containers are up before proceeding:

```bash
docker compose ps   # all 6 services must show status "running" (and "healthy" where configured)
```

Then verify each infrastructure service is actually ready to accept connections — not just running:

- **PostgreSQL (`db`):** `docker compose exec db pg_isready -U streamtube` — expect `accepting connections`
- **Redis (`redis`):** `docker compose exec redis redis-cli ping` — expect `PONG`
- **MinIO (`minio`):** `docker compose exec nestjs-api curl -sf http://minio:9000/minio/health/live` — expect exit code `0`
- **FFmpeg / ffprobe:** `docker compose exec nestjs-api ffmpeg -version` and `docker compose exec video-worker ffprobe -version` — expect exit code `0`
- **Video Worker (`video-worker`):** `docker compose logs --tail=30 video-worker` — expect `WorkerModule` initialized and listening

Only start the NestJS dev HTTP server (`npm run start:dev`) when the user **explicitly** asks to run the application — never as part of "start the environment".

## Development Environment

This project runs inside Docker. Always use the container for development:

```bash
# Start all Compose services (build Dockerfile.dev with ffmpeg on first run)
docker compose up -d --build

# Install dependencies (first time only)
docker compose exec nestjs-api npm install

# Apply TypeORM migrations
docker compose exec nestjs-api npm run migration:run

# Run the HTTP dev server (watch mode, only when explicitly requested)
docker compose exec nestjs-api npm run start:dev
```

Services in `compose.yaml`:
- `nestjs-api` — NestJS 11 API development container (`Dockerfile.dev` with `ffmpeg`/`ffprobe` + `curl`), port `3000`
- `db` — PostgreSQL 17, port `5432`, database `streamtube`, user/password `streamtube`
- `minio` — S3-compatible Object Storage (`pgsty/minio:latest`), S3 API port `9000`, console port `9001`, bucket `streamtube`
- `redis` — Redis 7 (`redis:7-alpine`), port `6379`, backing the BullMQ `video-processing` queue
- `video-worker` — Standalone NestJS worker (`npm run start:worker:dev` → `src/worker.main.ts`), no HTTP ports exposed
- `mailpit` — Local SMTP & web UI, SMTP port `1025`, HTTP UI/API port `8025`

All verification and teardown commands run on the **host machine**:

```bash
# Verify NestJS HTTP server when running (expect 200 + "Hello World!")
curl http://localhost:3000

# Verify PostgreSQL and Redis readiness
docker compose exec db pg_isready -U streamtube
docker compose exec redis redis-cli ping

# Check container logs
docker compose logs nestjs-api
docker compose logs video-worker
docker compose logs db

# Tear down the entire environment
docker compose down
```

## Commands

**Strict rule:** every `npm`, `npx`, `node`, `tsc`, and test command runs **inside the container**, never on the host. Running on the host causes env-var divergence (`DB_HOST`, `REDIS_HOST`, `STORAGE_ENDPOINT` resolve to `localhost` instead of the Compose service names), uses a different Node version, and produces results that do not reflect what runs in CI/prod.

### Container-only commands (always prefix with `docker compose exec nestjs-api`)

```bash
npm run start:dev                        # HTTP dev server with hot-reload
npm run build                            # Compile main.ts and worker.main.ts to dist/
npm run start:prod                       # Run compiled HTTP build (node dist/main)

npm run start:worker                     # Run standalone video worker (src/worker.main.ts)
npm run start:worker:dev                 # Run standalone video worker in watch mode
npm run start:worker:prod                # Run compiled video worker (node dist/worker.main)

npm run migration:run                    # Run pending TypeORM migrations
npm run migration:revert                 # Revert last executed migration
npm run migration:generate -- src/database/migrations/<Name>  # Generate migration diff
npm run openapi:export                   # Export synchronized openapi.json

npm test                                 # Unit + integration tests (--runInBand)
npm run test:integration                 # Integration tests only (--runInBand)
npm run test:watch                       # Unit/integration tests in watch mode
npm run test:cov                         # Coverage report (--runInBand)
npm run test:e2e                         # End-to-end HTTP tests (--runInBand)

npx tsc --noEmit                         # Type-check (required before declaring a task done)
npm run lint                             # ESLint with auto-fix
npm run format                           # Prettier formatting
```

### Host-only commands (Docker / connectivity probes)

```bash
docker compose ps
docker compose logs nestjs-api
docker compose logs video-worker
docker compose exec db pg_isready -U streamtube
docker compose exec redis redis-cli ping
curl http://localhost:3000
```

### Test execution

Integration and e2e suites share a single test database (`db`), object storage (`minio`), and Redis queue (`redis`). They **must** be run with `--runInBand` (configured by default in both `npm test` and `npm run test:e2e`):

```bash
docker compose exec nestjs-api npm test
docker compose exec nestjs-api npm run test:e2e
```

Parallel execution causes FK violations, deadlocks, and cross-suite contamination because suites clean or seed shared tables concurrently.

- **Queue isolation in publisher integration tests:** Because `video-worker` actively consumes the `video-processing` queue in Docker Compose, integration tests that inspect queued jobs before consumption (`src/videos/videos.service.integration-spec.ts`) pause the queue in `beforeAll` and drain/resume it in `afterAll`. E2E tests let `video-worker` consume jobs naturally end-to-end.
- **In-memory media fixtures:** Generate `.mp4` test fixtures directly into a `Buffer` via `ffmpeg ... -movflags frag_keyframe+empty_moov -f mp4 pipe:1` (`encoding: 'buffer'`) rather than writing temporary files outside the workspace.

During active development, run only the tests related to the file being changed (`npx jest path/to/file.spec.ts --runInBand`). Before declaring a task done, run the full suite — see the global `AGENTS.md` → "Definition of Done (Technical)".

## Long-running Processes

Commands that never exit (dev server, worker watch mode, test watch mode) must be run in background in the terminal tool — otherwise the agent blocks indefinitely waiting for the process to return.

This applies to: `start:dev`, `start:prod`, `start:worker`, `start:worker:dev`, `start:worker:prod`, `test:watch`, and any other persistent process.

## Test Type Selection

Choose the suffix by what the test really does, not by where the code under test lives. The suffix is a contract that drives Jest config (`testRegex`, parallelism), CI steps, and reader expectations.

| Suffix                  | Purpose                                                                                      | DB / external I/O | Location                     |
|-------------------------|----------------------------------------------------------------------------------------------|-------------------|------------------------------|
| `*.spec.ts`             | **Unit** — pure logic or DI module compilation, external collaborators mocked                | Forbidden         | Next to the source file      |
| `*.integration-spec.ts` | **Integration** — exercises real PostgreSQL, MinIO, Redis/BullMQ, Mailpit, or FFmpeg         | Required          | Next to the source file      |
| `*.e2e-spec.ts`         | **End-to-end** — full HTTP cycle via `supertest` against real Compose infrastructure         | Required          | `nestjs-project/test/`       |

A test that constructs a `TypeOrmModule.forRoot`, opens a connection, or hits `db`, `minio`, `redis`, or `mailpit` **must** be `*.integration-spec.ts`, never `*.spec.ts`. A test that boots the full Nest application and makes HTTP calls **must** be `*.e2e-spec.ts`.

Conventions for **how to write** each kind of test (mocking patterns, AAA structure, override strategies for global guards, etc.) live in `.agents/rules/nestjs-testing.md` and load when you edit a test file.

## Jest Configuration

These settings are required in `package.json` (jest config) and `test/jest-e2e.json` for the project's tests to work correctly:

- `setupFiles: ["dotenv/config"]` — without this, `.env` is not loaded inside the Jest process. `DB_HOST`, `REDIS_HOST`, `STORAGE_ENDPOINT`, `JWT_SECRET`, etc. fall back to undefined or to the host's `localhost`, breaking container-to-container DNS.
- `testRegex: '.*\\.(spec|integration-spec)\\.ts$'` — covers both unit (`*.spec.ts`) and integration (`*.integration-spec.ts`) suffixes.
- `maxWorkers: 1` / `--runInBand` — serializes test suites sharing the Compose infrastructure.

Do not add new test-file suffixes; if a new test type is needed, update the regex deliberately.

## Environment File Conventions

`.env` is parsed by both Docker Compose and `dotenv` — values containing shell-special characters (`<`, `>`, `|`, `&`, spaces) **must be quoted** or rewritten:

```dotenv
# Wrong — the unquoted angle brackets are shell redirection syntax and break parsing
MAIL_FROM=StreamTube <noreply@streamtube.local>

# Right — quote the value
MAIL_FROM="StreamTube <noreply@streamtube.local>"
```

Required and optional environment variables are validated at startup in `src/config/env.validation.ts` (`app`, `auth`, `database`, `mail`, `swagger`, `storage`, `queue`, and `videos` namespaces in `src/config/*.config.ts`) and documented in `.env.example`.

## Build Assets

`tsc` (and therefore `nest build`) only emits compiled `.ts` files to `dist/` (including `dist/main.js` and `dist/worker.main.js`). Any non-TypeScript runtime asset — Handlebars templates (`.hbs`), JSON fixtures, static config files, etc. — must be declared in `nest-cli.json` under `compilerOptions.assets` (with `watchAssets: true` for dev). Without that, the file exists in `src/` but is missing in `dist/` and runtime fails only after build.

## Architecture

NestJS 11 with domain-focused modules. Source lives in `src/`, compiled output in `dist/`.

- **HTTP API (`src/main.ts` → `AppModule`):** registers `ConfigModule`, `TypeOrmModule`, `BullModule` (producer connection), `AuthModule`, `StorageModule`, and `VideosModule` (`VideosController` + `VideosService` producer — no `@Processor` registered in the HTTP container).
- **Video Worker (`src/worker.main.ts` → `WorkerModule`):** standalone application context (`NestFactory.createApplicationContext`) registering `StorageModule`, `MediaProbeService`, and `VideoProcessor` (`@Processor('video-processing')`) to process `process-video` jobs asynchronously.
- Controllers handle HTTP routing and OpenAPI annotations (`nestjs-project/openapi.json` exported via `npm run openapi:export`); Services hold business logic.

## Code Conventions

- **TypeScript:** `nodenext` module resolution, `ES2023` target, `strictNullChecks` on, `noImplicitAny` off
- **Decorators:** `emitDecoratorMetadata` + `experimentalDecorators` enabled — required for NestJS DI
- **Prettier:** single quotes, trailing commas everywhere
- **ESLint:** `typescript-eslint` `recommendedTypeChecked` active (`npm run lint` must exit with 0)

## REST Conventions

This is a RESTful API. All endpoints must follow standard REST conventions — correct HTTP methods, proper status codes (`201` on creation, `204` on deletion without body, `206` on HTTP `Range` streaming, `416` on invalid byte ranges), plural resource nouns, and consistent URL structure. Details are enforced via rules on controller files.
