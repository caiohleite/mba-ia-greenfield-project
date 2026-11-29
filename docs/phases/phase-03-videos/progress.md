# phase-03-videos — Progress

**Status:** completed
**SIs:** 14/14 completed

### SI-03.1 — Infra: Dependências, FFmpeg no Container, Configurações Namespaced e Serviços MinIO/Redis
- **Status:** completed
- **Tests:** 9 passing (`src/config/env.validation.integration-spec.ts`)
- **Observations:**
  - Repositório `minio/minio` no Docker Hub / Quay.io passou a exigir autenticação upstream em 2025/2026; configurado o mirror comunitário compatível `pgsty/minio:latest` em `nestjs-project/compose.yaml` mantendo comando, portas (`9000:9000`, `9001:9001`), volume `minio_data:/data` e healthcheck HTTP `200` idênticos.

### SI-03.2 — Entidade Video, Relação Bidirecional com Channel, Exceções de Domínio e Migration CreateVideos
- **Status:** completed
- **Tests:** 13 passing (`src/videos/entities/video.entity.integration-spec.ts`, `src/channels/entities/channel.entity.integration-spec.ts`, `src/database/migrations.integration-spec.ts`)
- **Observations:** none

### SI-03.3 — StorageModule e StorageService (S3/MinIO Multipart, Presigning e Streams)
- **Status:** completed
- **Tests:** 8 passing (`src/storage/storage.module.spec.ts`, `src/storage/storage.service.spec.ts`, `src/storage/storage.service.integration-spec.ts`)
- **Observations:** none

### SI-03.4 — Utilitários de Short Code e Range, DTOs, VideosService e VideosModule (Producer)
- **Status:** completed
- **Tests:** 18 passing (`src/videos/short-code.util.spec.ts`, `src/videos/range-parser.util.spec.ts`, `src/videos/videos.module.spec.ts`, `src/videos/videos.service.spec.ts`, `src/videos/videos.service.integration-spec.ts`)
- **Observations:** none

### SI-03.5 — Pipeline FFmpeg/ffprobe, VideoProcessor e Container Standalone video-worker
- **Status:** completed
- **Tests:** 10 passing (`src/worker/worker.module.spec.ts`, `src/videos/media-probe.service.spec.ts`, `src/worker/video.processor.spec.ts`, `src/worker/video.processor.integration-spec.ts`)
- **Observations:** none

### SI-03.6 — Endpoint POST /videos/uploads
- **Status:** completed
- **Tests:** 5 passing (`test/videos-uploads-init.e2e-spec.ts`)
- **Observations:** none

### SI-03.7 — Endpoint POST /videos/:id/parts/:partNumber/presign
- **Status:** completed
- **Tests:** 4 passing (`test/videos-parts-presign.e2e-spec.ts`)
- **Observations:** none

### SI-03.8 — Endpoint POST /videos/:id/complete
- **Status:** completed
- **Tests:** 5 passing (`test/videos-complete.e2e-spec.ts`)
- **Observations:** none

### SI-03.9 — Endpoint DELETE /videos/:id/upload
- **Status:** completed
- **Tests:** 4 passing (`test/videos-upload-abort.e2e-spec.ts`)
- **Observations:** none

### SI-03.10 — Endpoint GET /videos/:shortCode
- **Status:** completed
- **Tests:** 4 passing (`test/videos-get-by-shortcode.e2e-spec.ts`)
- **Observations:** none

### SI-03.11 — Endpoint GET /videos/:shortCode/stream
- **Status:** completed
- **Tests:** 4 passing (`test/videos-stream.e2e-spec.ts`)
- **Observations:** none

### SI-03.12 — Endpoint GET /videos/:shortCode/download
- **Status:** completed
- **Tests:** 3 passing (`test/videos-download.e2e-spec.ts`)
- **Observations:** none

### SI-03.13 — Endpoint GET /videos/:shortCode/thumbnail
- **Status:** completed
- **Tests:** 3 passing (`test/videos-thumbnail.e2e-spec.ts`)
- **Observations:** none

### SI-03.14 — Exportação e Sincronização do Artefato OpenAPI (openapi.json)
- **Status:** completed
- **Tests:** 17 passing (`src/openapi-export.integration-spec.ts`, `test/swagger.e2e-spec.ts`)
- **Observations:**
  - Ajustado `src/openapi-export.integration-spec.ts` para gravar arquivo temporário dentro de `nestjs-project/.tmp-test/` (removido em `afterAll`) em vez de `os.tmpdir()`.
  - Configurado `--runInBand` (`maxWorkers: 1`) em `package.json` (`test:e2e`) e `test/jest-e2e.json` conforme documentado em `nestjs-project/CLAUDE.md`, eliminando contenção concorrente no banco compartilhado entre múltiplas suítes E2E.
