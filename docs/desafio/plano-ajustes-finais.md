# Plano de Ajustes Finais — Refinamento Pós-Avaliação (Fase 03: StreamTube)

- **Referência do Desafio:** `docs/desafio/desafio.md`
- **Referência da Avaliação:** `docs/desafio/avaliacao.md` *(Nota atual: `91,9 / 100` — `1.470 / 1.600` pontos)*
- **Arquivo de Controle de Execução (Retomada):** `docs/desafio/progresso-ajustes-finais.md` *(a ser criado na Etapa 0 da execução)*
- **Abordagem:** Cirúrgica, de mínimo impacto, orientada a testes (*TDD: Red → Green → Confronto com Avaliação → Commit Atômico*), estritamente restrita aos **5 Itens Prioritários** registrados na Seção 5 de `docs/desafio/avaliacao.md`.

---

## 1. Diretrizes Inegociáveis e Regras de Ouro

1. **CONFINAMENTO ESTRITO AO DIRETÓRIO DO PROJETO (PROIBIDO ALTERAR ARQUIVOS EXTERNOS):**
   - **É terminantemente proibido criar, editar, mover ou remover qualquer arquivo fora da raiz do repositório `mba-ia-greenfield-project/` e seus subdiretórios.**
   - Isso proíbe expressamente tocar em `~/.gemini/config/*`, `$HOME/*`, `/etc/hosts`, `/tmp/*` no host ou diretórios pais.
   - Qualquer fixture temporária necessária durante testes ou verificações empíricas deve residir em memória (`Buffer` / `pipe:1`) ou exclusivamente dentro de `nestjs-project/.tmp-test/` (com limpeza obrigatória antes do commit).
2. **EXECUÇÃO SEQUENCIAL BLOQUEANTE E DIRIGIDA A TESTES (TDD):**
   - Os 5 itens prioritários devem ser executados **um por vez**, na ordem `ITEM-01 → ITEM-02 → ITEM-03 → ITEM-04 → ITEM-05 → GATE-FINAL`.
   - Em cada item: **(a) Fase RED** (escrever/ajustar o teste que reproduz a falha apontada na avaliação e confirmar que falha pelo motivo esperado) → **(b) Fase GREEN** (implementação cirúrgica mínima até os testes passarem) → **(c) Qualidade Local** (`npx tsc --noEmit` + `npm run lint` + suíte afetada) → **(d) Confronto Obrigatório com `docs/desafio/avaliacao.md`** → **(e) Atualização do Arquivo de Controle + Commit Atômico**.
   - **Regra de bloqueio:** É proibido iniciar o `ITEM-0(N+1)` enquanto qualquer critério de teste ou de confronto do `ITEM-0N` estiver pendente ou falhando.
3. **EXECUÇÃO DE COMANDOS NODE/NPM DENTRO DO CONTAINER:**
   - Conforme `AGENTS.md` e `nestjs-project/AGENTS.md`, todo comando `npm`, `npx`, `jest`, `tsc` e `eslint` do backend deve rodar **dentro do container `nestjs-api`** (`docker compose exec -T nestjs-api ...`), nunca diretamente no host.
4. **CONSULTA OBRIGATÓRIA AO CONTEXT7 MCP:**
   - Antes de implementar chamadas novas de bibliotecas (`HeadObjectCommand` / erros S3 do `@aws-sdk/client-s3` ou opções do `bullmq`), consultar a documentação oficial correspondente à versão instalada em `nestjs-project/package.json` via MCP `context7` (`resolve-library-id` + `query-docs`), conforme exigido em `AGENTS.md`.
5. **GIT FLOW E COMMITS ATÔMICOS:**
   - **Jamais** commitar diretamente na `main` (que deve permanecer intacta em `8459b2f`).
   - Trabalhar em uma branch dedicada criada a partir da branch de integração (`feature/implementa-desafio-dev`): `bugfix/ajustes-finais-avaliacao`, realizando **1 commit atômico por item prioritário** e integrando de volta ao final somente após aprovação integral da *Definition of Done*.

---

## 2. Escopo Negativo — O Que NÃO Deve Ser Alterado (Proteção contra Regressão)

Como a aplicação já atingiu `91,9 / 100` e zero cláusulas de reprova automática, qualquer refatoração cosmética ou fora dos 5 itens prioritários aumenta o risco de regressão sem ganho real. **Ficam explicitamente fora de escopo:**

- **Artefatos históricos de planejamento (`docs/decisions/technical-decisions-phase-03-videos.md` e `docs/phases/phase-03-videos/{context,validation,library-refs,phase-03-videos,progress}.md`):** Não devem ser editados. Alterá-los invalidaria os timestamps cruzados de `sources_mtime` entre `context.md`, `validation.md` e `phase-03-videos.md`, criando risco em cláusula eliminatória (`validation.md` precisa permanecer íntegro e `clean`).
- **Extração de classe `VideosRepository` separada:** Não listada entre os 5 itens prioritários da Seção 5 de `avaliacao.md`; mantê-la fora evita reescrever centenas de linhas de `VideosService` e de seus mocks unitários existentes. O desacoplamento modular exigido no Item 4 foca cirurgicamente na fronteira `VideosModule ↔ ChannelsModule`.
- **Código de produção de `next-frontend/` e módulos das Fases 01–02 (`auth/`, `users/`, `mail/`):** Intocados (exceto a criação simétrica de `next-frontend/AGENTS.md` no Item 5 e a adição cirúrgica de `findByUserId` em `ChannelsService` no Item 4).
- **Fundação original `.claude/` e `CLAUDE.md` (exceto a linha `cp .env.example .env` em `nestjs-project/CLAUDE.md`):** Toda a estrutura `.claude/{agents,rules,skills}` e `.mcp.json` permanece intacta para preservar compatibilidade dupla com o repositório base.

---

## 3. Controle de Execução e Protocolo de Retomada (`docs/desafio/progresso-ajustes-finais.md`)

### 3.1. Estrutura do Arquivo de Controle

Na **Etapa 0 (Preflight)** da execução, criar o arquivo `docs/desafio/progresso-ajustes-finais.md` com o seguinte template exato:

```markdown
# Controle de Execução — Ajustes Finais (Fase 03)

- **Plano de Referência:** `docs/desafio/plano-ajustes-finais.md`
- **Avaliação de Referência:** `docs/desafio/avaliacao.md`
- **Branch Base:** `feature/implementa-desafio-dev`
- **Branch de Trabalho:** `bugfix/ajustes-finais-avaliacao`
- **Status Geral:** `in_progress`
- **Item Atual:** `ETAPA-0`

## Quadro de Checkpoints

| ID | Item Prioritário | Sub-estágio Atual | Testes Validados | Confronto `avaliacao.md` | Commit Atômico |
| :--- | :--- | :---: | :--- | :---: | :---: |
| `ETAPA-0` | Preflight, Branch e Baseline | `pending` | — | — | — |
| `ITEM-01` | Integridade do Data Plane S3 (`completeUpload` + `openVideoStream`) | `pending` | — | `pending` | — |
| `ITEM-02` | Assinatura SigV4 para Clientes Externos | `pending` | — | `pending` | — |
| `ITEM-03` | Isolamento Determinístico no Teste do Worker e Sufixos | `pending` | — | `pending` | — |
| `ITEM-04` | Resiliência Transacional, RFC 5987 e Desacoplamento Modular | `pending` | — | `pending` | — |
| `ITEM-05` | Fidelidade Nativa no Google Antigravity | `pending` | — | `pending` | — |
| `GATE-FINAL` | Definition of Done Completa e Auditoria de Fronteira | `pending` | — | `pending` | — |

## Diário Detalhado por Item

### ITEM-01 — Integridade do Data Plane S3
- **Sub-estágio:** `pending` *(valores válidos: `pending` | `red` | `green` | `verified` | `completed`)*
- **Evidência RED:** _pendente_
- **Evidência GREEN + Lint/TSC:** _pendente_
- **Confronto com `avaliacao.md` (Q05, Q06, Q08, Seção 5.1):** _pendente_

### ITEM-02 — Assinatura SigV4 para Clientes Externos
- **Sub-estágio:** `pending`
- **Evidência RED:** _pendente_
- **Evidência GREEN + Prova Empírica Host:** _pendente_
- **Confronto com `avaliacao.md` (Q05, Q10, Q15, Seção 5.2):** _pendente_

### ITEM-03 — Isolamento Determinístico no Teste do Worker e Sufixos
- **Sub-estágio:** `pending`
- **Evidência RED / Cobertura Antes:** _pendente_
- **Evidência GREEN / Cobertura Depois:** _pendente_
- **Confronto com `avaliacao.md` (Q12, Seção 5.3):** _pendente_

### ITEM-04 — Resiliência Transacional, RFC 5987 e Desacoplamento Modular
- **Sub-estágio:** `pending`
- **Evidência RED:** _pendente_
- **Evidência GREEN + Lint/TSC:** _pendente_
- **Confronto com `avaliacao.md` (Q07, Q08, Q09, Q11, Seção 5.4):** _pendente_

### ITEM-05 — Fidelidade Nativa no Google Antigravity
- **Sub-estágio:** `pending`
- **Evidência RED (Auditoria de Primitivas/MCP):** _pendente_
- **Evidência GREEN (Validação JSON + Zero Primitivas Órfãs):** _pendente_
- **Confronto com `avaliacao.md` (Q16, Seção 5.5):** _pendente_

### GATE-FINAL — Validação Global e Entrega
- **Sub-estágio:** `pending`
- **Suíte Unit + Integration (`npm test`):** _pendente_
- **Suíte E2E (`npm run test:e2e`):** _pendente_
- **Typecheck / Lint / Build / OpenAPI:** _pendente_
- **Auditoria de Confinamento e Git Flow:** _pendente_
```

### 3.2. Protocolo de Atualização e Retomada pós-Interrupção

1. **Persistência imediata em disco a cada transição de sub-estágio:** Sempre atualizar `docs/desafio/progresso-ajustes-finais.md` **imediatamente** ao entrar em `red`, ao atingir `green`, ao concluir `verified` e antes do `git commit` (`completed`). Na hora do commit atômico do item, `docs/desafio/progresso-ajustes-finais.md` é incluído no mesmo `git add` do item (registrando no quadro o SHA do item anterior se desejado e `completed` para o item corrente), garantindo `working tree clean` ao fim de cada item.
2. **Procedimento obrigatório ao retomar após interrupção inesperada:**
   - Ler `docs/desafio/progresso-ajustes-finais.md` e executar `git branch --show-current`, `git status --short` e `git log --oneline -n 8`.
   - **Caso A — Árvore limpa (`git status` vazio):** Todos os itens com `completed` e commit presente no `git log` estão íntegros; retomar diretamente no primeiro item cujo sub-estágio seja `pending`, sem refazer itens anteriores.
   - **Caso B — Alterações não commitadas (`git status` não vazio):** Inspecionar `Item Atual` e `Sub-estágio` em `docs/desafio/progresso-ajustes-finais.md` + `git diff`:
     - Verificar que nenhum arquivo modificado pertence a outro item fora do `Item Atual` nem está fora do repositório.
     - Se `Sub-estágio == red`: reexecutar o comando de teste do item para confirmar a falha esperada e avançar para `green`.
     - Se `Sub-estágio == green` ou `verified`: reexecutar os testes do item + `npx tsc --noEmit` + `npm run lint`, concluir a matriz de confronto com `avaliacao.md` e realizar o commit atômico.
   - Confirmar também `docker compose ps` em `nestjs-project/` antes de retomar qualquer comando de teste.

---

## 4. Etapa 0 — Preflight, Branch de Trabalho e Baseline

### 4.1. Objetivo
Garantir isolamento no Git Flow (sem tocar em `main`), ambiente Docker 100% operacional, baseline verde conhecida e criação inicial do arquivo de controle.

### 4.2. Passos de Execução
1. Verificar branch atual e limpeza da árvore:
   - `git status --short`
   - `git branch --show-current` (confirmar que está em `feature/implementa-desafio-dev` e que `main` permanece em `8459b2f`).
2. Criar a branch dedicada para os ajustes:
   - `git checkout -b bugfix/ajustes-finais-avaliacao`
3. Verificar saúde dos 6 containers em `nestjs-project/`:
   - `docker compose -f nestjs-project/compose.yaml up -d`
   - `docker compose -f nestjs-project/compose.yaml ps` (confirmar `nestjs-api`, `video-worker`, `db`, `minio`, `redis` e `mailpit` em execução/saudáveis).
4. Executar baseline rápida de tipagem:
   - `docker compose -f nestjs-project/compose.yaml exec -T nestjs-api npx tsc --noEmit`
5. Criar `docs/desafio/progresso-ajustes-finais.md` marcando `ETAPA-0` como `completed` e `Item Atual: ITEM-01`, e realizar commit inicial de controle:
   - **Commit 0:** `chore(desafio): inicia controle de execucao dos ajustes finais`

---

## 5. Detalhamento dos Itens Prioritários

---

### ITEM-01 — Integridade do Data Plane S3 (`completeUpload` + `openVideoStream`)

#### 5.1.1. Diagnóstico na `avaliacao.md` (Seção 5.1 + Q05, Q06 e Q08)
- **Q05 (Erro 2 & 3):** `VideosService.completeUpload` não executa `HeadObjectCommand` após `completeMultipartUpload`, confiando cegamente no `sizeBytes` declarado em `POST /videos/uploads` (permitindo burlar o limite de 10 GiB e gravando `videos.size_bytes` divergente do objeto real). Além disso, `VIDEO_MULTIPART_PART_SIZE_BYTES` em `env.validation.ts` usa `.positive()` em vez de `.min(5242880)` (mínimo de 5 MiB da especificação S3 Multipart).
- **Q08 (Erro 1):** Quando `videos.size_bytes` diverge do objeto real no S3, `VideosService.openVideoStream` retorna `Content-Range` falso, anuncia `Content-Length` incorreto e deixa vazar **`HTTP 500 Internal Server Error`** (`InvalidRange` não tratado do S3) em vez de `416 VIDEO_RANGE_NOT_SATISFIABLE`.
- **Q06 (Erro 1 — conectado ao `headObject`):** `VideoProcessor.isNotFoundError` era código morto porque `presignGetObjectInternal` não faz chamada de rede ao S3; validar o objeto via `headObject(video.storage_key)` antes do probe torna a verificação de inexistência (`NoSuchKey`/`404`) efetiva e alcançável.

#### 5.1.2. Escopo Cirúrgico de Arquivos
- `nestjs-project/src/storage/storage.service.ts`
- `nestjs-project/src/storage/storage.service.spec.ts`
- `nestjs-project/src/storage/storage.service.integration-spec.ts`
- `nestjs-project/src/videos/videos.service.ts`
- `nestjs-project/src/videos/videos.controller.ts`
- `nestjs-project/openapi.json` *(regerado via `npm run openapi:export`)*
- `nestjs-project/src/worker/video.processor.ts`
- `nestjs-project/src/worker/video.processor.spec.ts`
- `nestjs-project/src/config/env.validation.ts`
- `nestjs-project/src/config/env.validation.integration-spec.ts`
- `nestjs-project/src/videos/videos.service.spec.ts`
- `nestjs-project/test/videos-complete.e2e-spec.ts`
- `nestjs-project/test/videos-stream.e2e-spec.ts`

#### 5.1.3. Ciclo TDD — Passo a Passo

1. **Consulta Context7 (Pré-implementação):**
   - Consultar `@aws-sdk/client-s3` v3 via MCP `context7` (`HeadObjectCommand`, propriedades `ContentLength` / `ContentType` e estrutura de erro `InvalidRange` / `NotFound` / `NoSuchKey`).
2. **Fase RED (Escrever testes que falham primeiro):**
   - **`storage.service.spec.ts` & `storage.service.integration-spec.ts`:** Adicionar teste para `storageService.headObject(key)` retornando `{ contentLength, contentType }` exatos de um objeto gravado no MinIO e rejeitando chave inexistente com erro `NotFound`/`404`.
   - **`videos.service.spec.ts`:**
     - Em `completeUpload`: testar que, após `completeMultipartUpload`, `headObject` é chamado; se `contentLength > maxSizeBytes`, chama `storageService.deleteObject(storage_key)`, limpa `upload_id` e lança `VideoTooLargeException` (`413`); se `contentLength <= 0`, chama `deleteObject` e lança `MultipartCompletionFailedException` (`400`); se válido mas diferente do `sizeBytes` declarado inicialmente (ex.: declarou `500000` e enviou `9722`), reconcilia `video.size_bytes = '9722'`.
     - Em `openVideoStream`: testar que (a) respostas `206` usam `objectStream.contentLength` e `objectStream.contentRange` reais retornados pelo S3 (com fallback para `parsed`), e (b) quando `storageService.getObjectStream` rejeita com erro S3 `InvalidRange` (`name: 'InvalidRange'` ou `$metadata.httpStatusCode: 416`), o serviço consulta `headObject` (com fallback para `totalSize`) e traduz para `VideoRangeNotSatisfiableException` (`416`) em vez de propagar `500`.
   - **`video.processor.spec.ts`:** Adicionar caso onde `storageService.headObject` rejeita com `{ name: 'NotFound', $metadata: { httpStatusCode: 404 } }`, provando que `VideoProcessor.process` converte via `isNotFoundError` em `UnrecoverableError`.
   - **`env.validation.integration-spec.ts`:** Adicionar caso rejeitando `VIDEO_MULTIPART_PART_SIZE_BYTES: '1048576'` (`< 5242880`).
   - **`test/videos-complete.e2e-spec.ts` & `test/videos-stream.e2e-spec.ts`:**
     - Em `videos-complete.e2e-spec.ts`: iniciar upload declarando `sizeBytes: 500000`, enviar fixture MP4 menor (`fixtureBuffer.length`), concluir upload e validar que `CompleteUploadResponseDto.sizeBytes` e `videos.size_bytes` no PostgreSQL foram reconciliados para `fixtureBuffer.length`.
     - Em `videos-stream.e2e-spec.ts`: reproduzir o cenário exato do teste ao vivo da banca (forçar divergência `videoRepository.update({ id }, { size_bytes: '500000' })` sobre vídeo `ready` de `~9.7 KB` no MinIO e requisitar `Range: bytes=400000-450000` e `Range: bytes=0-511`), exigindo `416 VIDEO_RANGE_NOT_SATISFIABLE` com `Content-Range: bytes */<fixtureBuffer.length>` (jamais `500`) e `206` com `Content-Range: bytes 0-511/<fixtureBuffer.length>`.
   - Executar os testes acima no container `nestjs-api` e registrar a falha esperada (`RED`) em `docs/desafio/progresso-ajustes-finais.md`.
3. **Fase GREEN (Implementação Cirúrgica):**
   - **`StorageService` (`src/storage/storage.service.ts`):** Adicionar `HeadObjectCommand` e implementar `async headObject(key: string): Promise<{ contentLength: number; contentType: string | undefined }>`.
   - **`VideosService.completeUpload` (`src/videos/videos.service.ts`):** Logo após `completeMultipartUpload`, executar `const head = await this.storageService.headObject(video.storage_key)`:
     - Se `head.contentLength <= 0`: remover objeto (`deleteObject`), atualizar `upload_id: null` no rascunho e lançar `MultipartCompletionFailedException('Assembled video object is empty')`.
     - Se `head.contentLength > this.config.maxSizeBytes`: remover objeto (`deleteObject`), atualizar `upload_id: null` no rascunho e lançar `VideoTooLargeException(this.config.maxSizeBytes)`.
     - Caso válido: atualizar `video.size_bytes = String(head.contentLength)` antes de persistir a transição e retornar `sizeBytes: head.contentLength`.
   - **`VideosService.openVideoStream` (`src/videos/videos.service.ts`):**
     - Envolver `this.storageService.getObjectStream(video.storage_key, parsed.rangeHeader)` em `try/catch`: se o erro for `InvalidRange` (`name === 'InvalidRange'`, `Code === 'InvalidRange'` ou `$metadata?.httpStatusCode === 416`), consultar `headObject(video.storage_key)` para obter `actualSize` (reconciliando `size_bytes` no banco de forma *best-effort*) e lançar `new VideoRangeNotSatisfiableException(actualSize)`.
     - Retornar `contentLength: objectStream.contentLength ?? parsed.contentLength` e `contentRange: objectStream.contentRange ?? parsed.contentRangeHeader`.
   - **`VideoProcessor.process` (`src/worker/video.processor.ts`):** Invocar `await this.storageService.headObject(video.storage_key)` dentro do bloco `try` antes de `presignGetObjectInternal` (e ajustar `mockStorageService.headObject` nos testes unitários existentes de `video.processor.spec.ts`), ativando de forma real o ramo `this.isNotFoundError(error) → UnrecoverableError`.
   - **`env.validation.ts`:** Alterar `VIDEO_MULTIPART_PART_SIZE_BYTES` para `Joi.number().integer().min(5242880).default(10485760)`.
   - **`VideosController.completeUpload` + OpenAPI:** Adicionar `@ApiResponse({ status: 413, description: 'Assembled video object exceeds the 10 GiB limit', schema: { $ref: getSchemaPath(ApiErrorEnvelope) } })` em `POST /videos/:id/complete` e executar `docker compose exec -T nestjs-api npm run openapi:export`.
4. **Qualidade Local:**
   - Executar no container `nestjs-api`:
     - `npx jest src/storage/storage.service.spec.ts src/storage/storage.service.integration-spec.ts src/videos/videos.service.spec.ts src/worker/video.processor.spec.ts src/config/env.validation.integration-spec.ts src/openapi-export.integration-spec.ts --runInBand`
     - `npx jest --config ./test/jest-e2e.json test/videos-complete.e2e-spec.ts test/videos-stream.e2e-spec.ts --runInBand`
     - `npx tsc --noEmit && npm run lint`

#### 5.1.4. Matriz de Confronto com `docs/desafio/avaliacao.md` (Gate Bloqueante)

| Ponto da Avaliação (`avaliacao.md`) | Verificação Exigida | Resultado Esperado |
| :--- | :--- | :--- |
| **Q05 (Erro 2) / Seção 5.1:** `HeadObjectCommand` pós-upload bloqueando excesso > 10 GiB e sincronizando `size_bytes` | `videos.service.spec.ts` + `test/videos-complete.e2e-spec.ts` | Objeto > `maxSizeBytes` deletado do S3 + `413 VIDEO_TOO_LARGE`; objeto válido atualiza `videos.size_bytes` real |
| **Q05 (Erro 3):** `VIDEO_MULTIPART_PART_SIZE_BYTES >= 5 MiB` | `env.validation.integration-spec.ts` | Valores `< 5242880` rejeitados no bootstrap do Joi |
| **Q08 (Erro 1) / Seção 5.1:** `ContentLength`/`ContentRange` reais do S3 e tradução de `InvalidRange` para `416` | `videos.service.spec.ts` + `test/videos-stream.e2e-spec.ts` | Zero `HTTP 500` em `Range` fora do objeto real; retorna `416` com `Content-Range: bytes */<realSize>` e `206` com `Content-Range` real |
| **Q06 (Erro 1):** `VideoProcessor.isNotFoundError` alcançável | `video.processor.spec.ts` | Chave ausente no S3 capturada via `headObject` e convertida em `UnrecoverableError` |
| **Q13:** `openapi.json` sincronizado | `openapi-export.integration-spec.ts` | `100%` sincronizado com `VideosController` |

#### 5.1.5. Commit Atômico do ITEM-01
- Atualizar `docs/desafio/progresso-ajustes-finais.md` (`ITEM-01` = `completed`, `Item Atual` = `ITEM-02`).
- **Mensagem do Commit:** `fix(videos): valida tamanho real no S3 via HeadObject e blinda streaming Range/416`

---

### ITEM-02 — Assinatura SigV4 para Clientes Externos (Split-Horizon Docker vs Host)

#### 5.2.1. Diagnóstico na `avaliacao.md` (Seção 5.2 + Q05, Q10 e Q15)
- **Q05 (Erro 1) / Seção 5.2:** Com `STORAGE_PUBLIC_ENDPOINT` vazio por padrão, `StorageService` assinava `UploadPartCommand` com `http://minio:9000` (`Host: minio:9000`). Clientes na máquina host falhavam em DNS (`minio` não resolve no host) ou recebiam `403 SignatureDoesNotMatch` ao trocar para `localhost:9000`; inversamente, definir `STORAGE_PUBLIC_ENDPOINT=http://localhost:9000` quebrava as suítes dentro de `nestjs-api` porque `127.0.0.1:9000` no container da API não encaminhava para `minio:9000`.
- **Q10 (Erro 1) & Q15 (Erro 1) — diretamente acoplados ao setup de `.env`/`compose.yaml`:** `video-worker` exigia `.env` obrigatório sem `required: false` (enquanto `nestjs-api` omitia `env_file`), `DB_HOST` em `env.validation.ts` tinha default `'localhost'` em vez de `'db'`, e `nestjs-project/{CLAUDE,AGENTS}.md` omitiam `cp .env.example .env`.

#### 5.2.2. Desenho Arquitetural de Mínimo Impacto (100% Dentro do Projeto)
- Manter `STORAGE_ENDPOINT=http://minio:9000` para toda comunicação interna container-a-container (`internalClient` na API e no `video-worker`).
- Definir `STORAGE_PUBLIC_ENDPOINT=http://localhost:9000` como default em `.env.example`, `env.validation.ts` (`.empty('').default('http://localhost:9000')`) e `storage.config.ts` (e atualizar `nestjs-project/.env` local caso exista), fazendo `publicSignerClient` assinar `UploadPartCommand` com `Host: localhost:9000`.
- Instalar `socat` em `nestjs-project/Dockerfile.dev` e configurar o comando do container `nestjs-api` em `nestjs-project/compose.yaml` para iniciar em background um encaminhador TCP camada 4 em loopback (`socat TCP-LISTEN:9000,bind=127.0.0.1,fork,reuseaddr TCP:minio:9000 & exec tail -f /dev/null`):
  - **Na máquina host / navegador:** `PUT http://localhost:9000/streamtube/...` atinge diretamente a porta publicada `9000:9000` do container `minio` com cabeçalho `Host: localhost:9000` intacto → `200 OK` + `ETag`.
  - **Dentro do container `nestjs-api` (suítes Jest de integração e E2E):** `fetch('http://localhost:9000/streamtube/...')` conecta em `127.0.0.1:9000`, que encaminha os bytes TCP puros para `minio:9000` **preservando `Host: localhost:9000` intacto** → `200 OK` + `ETag`, sem alterar nenhuma linha de `fetch(uploadUrl)` nos testes existentes e sem conflitar com portas do host!
- Padronizar `env_file` com `required: false` em `nestjs-api` e `video-worker` no `compose.yaml`, ajustar `DB_HOST` default para `'db'` em `env.validation.ts`, e documentar `cp .env.example .env` em `nestjs-project/CLAUDE.md`, `nestjs-project/AGENTS.md` e `.agents/rules/nestjs-project.md`.

#### 5.2.3. Escopo Cirúrgico de Arquivos
- `nestjs-project/Dockerfile.dev`
- `nestjs-project/compose.yaml`
- `nestjs-project/.env.example` *(+ atualização local de `nestjs-project/.env`, ignorado pelo Git)*
- `nestjs-project/src/config/env.validation.ts`
- `nestjs-project/src/config/storage.config.ts`
- `nestjs-project/src/config/env.validation.integration-spec.ts`
- `nestjs-project/test/videos-uploads-init.e2e-spec.ts`
- `nestjs-project/CLAUDE.md`
- `nestjs-project/AGENTS.md`
- `.agents/rules/nestjs-project.md`

#### 5.2.4. Ciclo TDD — Passo a Passo

1. **Fase RED (Escrever testes que falham primeiro):**
   - **`env.validation.integration-spec.ts`:** Asserir que, quando `STORAGE_PUBLIC_ENDPOINT` é omitido ou vazio (`''`), o schema aplica default `'http://localhost:9000'`, e que quando `DB_HOST` é omitido, o schema aplica default `'db'`.
   - **`test/videos-uploads-init.e2e-spec.ts`:** Em `inicia-upload-valido-retorna-draft-e-partes-presignadas`, asserir que `new URL(body.parts[0].uploadUrl).origin` é `'http://localhost:9000'` (acessível ao cliente externo) e realizar um `PUT` real na `uploadUrl` confirmando `status === 200` e `ETag` válido.
   - Executar os dois arquivos de teste no container `nestjs-api` e confirmar a falha (`RED`: `origin` retornava `http://minio:9000` e `DB_HOST` retornava `'localhost'`). Registrar em `docs/desafio/progresso-ajustes-finais.md`.
2. **Fase GREEN (Implementação Cirúrgica):**
   - **`nestjs-project/Dockerfile.dev`:** Adicionar `socat` ao `apt-get install -y --no-install-recommends procps curl ffmpeg socat`.
   - **`nestjs-project/compose.yaml`:**
     - Em `nestjs-api`: definir `env_file: [{ path: .env, required: false }]` e `command: ["sh", "-c", "socat TCP-LISTEN:9000,bind=127.0.0.1,fork,reuseaddr TCP:minio:9000 & exec tail -f /dev/null"]`.
     - Em `video-worker`: alterar `env_file` para `[{ path: .env, required: false }]` (com variáveis de ambiente default seguras ou lidas do `.env` quando presente).
   - **`nestjs-project/.env.example` (e `nestjs-project/.env` local):** Definir `STORAGE_PUBLIC_ENDPOINT=http://localhost:9000`.
   - **`nestjs-project/src/config/env.validation.ts`:**
     - Alterar `DB_HOST` de `.default('localhost')` para `.default('db')`.
     - Alterar `STORAGE_PUBLIC_ENDPOINT` para `Joi.string().uri({ scheme: ['http', 'https'] }).empty('').default('http://localhost:9000')`.
   - **`nestjs-project/src/config/storage.config.ts`:** Ajustar `publicEndpoint: process.env.STORAGE_PUBLIC_ENDPOINT?.trim() || 'http://localhost:9000'`.
   - **`nestjs-project/CLAUDE.md`, `nestjs-project/AGENTS.md` e `.agents/rules/nestjs-project.md`:** Adicionar `cp .env.example .env` como primeiro passo em `## Development Environment`.
   - Recriar os containers com a nova imagem: `docker compose -f nestjs-project/compose.yaml up -d --build`.
3. **Qualidade Local + Prova Empírica ao Vivo a partir do Host:**
   - No container `nestjs-api`:
     - `npx jest src/config/env.validation.integration-spec.ts src/storage/storage.service.integration-spec.ts src/videos/videos.service.integration-spec.ts --runInBand`
     - `npx jest --config ./test/jest-e2e.json test/videos-uploads-init.e2e-spec.ts test/videos-parts-presign.e2e-spec.ts test/videos-complete.e2e-spec.ts --runInBand`
     - `npx tsc --noEmit && npm run lint && npm run build`
   - **Prova empírica ao vivo no Host** (reproduzindo exatamente o teste da banca sem criar nenhum arquivo fora do projeto):
     1. Subir temporariamente a API compilada em background dentro de `nestjs-api` (`node dist/main`), aguardar `http://localhost:3000` responder `200`, executar a partir do **host** o ciclo completo `POST http://localhost:3000/auth/register` → confirmar → `login` → `POST http://localhost:3000/videos/uploads` → `PUT <uploadUrl>` direto do host sem modificar a URL → `POST http://localhost:3000/videos/:id/complete` → aguardar `GET http://localhost:3000/videos/:shortCode` atingir `status: "ready"`, limpar os registros criados e encerrar o processo `node dist/main`.

#### 5.2.5. Matriz de Confronto com `docs/desafio/avaliacao.md` (Gate Bloqueante)

| Ponto da Avaliação (`avaliacao.md`) | Verificação Exigida | Resultado Esperado |
| :--- | :--- | :--- |
| **Q05 (Erro 1) / Seção 5.2:** Upload a partir da máquina host sem falha de DNS nem `403 SignatureDoesNotMatch` | Prova empírica ao vivo do host contra `http://localhost:3000` + `PUT uploadUrl` | `PUT` para `http://localhost:9000/streamtube/...` retorna `200 OK` com `ETag`; vídeo atinge `ready` |
| **Q05 (Erro 1):** Suítes containerizadas continuam verdes com `STORAGE_PUBLIC_ENDPOINT=http://localhost:9000` | `storage.service.integration-spec.ts`, `videos.service.integration-spec.ts` e `test/videos-*.e2e-spec.ts` | `100%` dos testes passam dentro de `nestjs-api` via bridge `socat` em `127.0.0.1:9000` |
| **Q10 (Erro 1):** Simetria de `env_file` e `DB_HOST` default `'db'` | `compose.yaml` + `env.validation.integration-spec.ts` | `DB_HOST` default `'db'`; `compose.yaml` não quebra se `.env` ainda não existir |
| **Q15 (Erro 1):** Setup documenta `cp .env.example .env` | `nestjs-project/{CLAUDE,AGENTS}.md` + `.agents/rules/nestjs-project.md` | Passo `cp .env.example .env` presente antes de `docker compose up -d --build` |

#### 5.2.6. Commit Atômico do ITEM-02
- Atualizar `docs/desafio/progresso-ajustes-finais.md` (`ITEM-02` = `completed`, `Item Atual` = `ITEM-03`).
- **Mensagem do Commit:** `fix(storage): resolve split-horizon SigV4 para clientes externos e alinha setup Docker`

---

### ITEM-03 — Isolamento Determinístico no Teste do Worker e Sufixos de Teste

#### 5.3.1. Diagnóstico na `avaliacao.md` (Seção 5.3 + Q12)
- **Q12 (Erro 1) / Seção 5.3:** `src/worker/video.processor.integration-spec.ts` subia um `WorkerModule` completo ouvindo a mesma fila Redis `video-processing` que o container `video-worker` ativo, causando corrida 50/50 sobre quem consumia os jobs e derrubando a cobertura medida de `MediaProbeService` para `44,68%` de branches.
- **Q12 (Erro 2) / Seção 5.3:** `src/videos/videos.module.spec.ts` e `src/worker/worker.module.spec.ts` abrem conexões reais com PostgreSQL e Redis, mas usavam o sufixo unitário `*.spec.ts` em vez de `*.integration-spec.ts` (violando a regra estrita de `nestjs-project/CLAUDE.md` linhas 136–143).
- **Q12 (Erro 3):** Cobertura unitária abaixo da meta (`>= 80%–90%`) nos ramos de leitura/streaming/presign de `VideosService` e na propagação de `responseHeaders` em `DomainExceptionFilter` (`domain-exception.filter.spec.ts`).

#### 5.3.2. Escopo Cirúrgico de Arquivos
- `nestjs-project/src/worker/video.processor.integration-spec.ts`
- `nestjs-project/src/videos/videos.module.spec.ts` → renomeado via `git mv` para `nestjs-project/src/videos/videos.module.integration-spec.ts`
- `nestjs-project/src/worker/worker.module.spec.ts` → renomeado via `git mv` para `nestjs-project/src/worker/worker.module.integration-spec.ts`
- `nestjs-project/src/common/filters/domain-exception.filter.spec.ts`
- `nestjs-project/src/videos/media-probe.service.spec.ts`
- `nestjs-project/src/videos/videos.service.spec.ts`

#### 5.3.3. Ciclo TDD — Passo a Passo

1. **Fase RED / Diagnóstico Quantitativo Inicial:**
   - Executar no container `nestjs-api`:
     - `npx jest src/worker/video.processor.integration-spec.ts src/videos/media-probe.service.spec.ts src/videos/videos.service.spec.ts src/common/filters/domain-exception.filter.spec.ts --coverage --runInBand`
   - Registrar em `docs/desafio/progresso-ajustes-finais.md` os percentuais iniciais de cobertura de branches de `media-probe.service.ts`, `videos.service.ts` e `domain-exception.filter.ts`, além da constatação de que `videos.module.spec.ts` e `worker.module.spec.ts` são capturados por `--testRegex="\.spec\.ts$"` abrindo conexões reais.
2. **Fase GREEN (Refatoração Determinística de Testes + Renomeação + Cobertura):**
   - **`src/worker/video.processor.integration-spec.ts`:**
     - Seguindo `.agents/skills/testing-guide-nestjs-project/artifacts/future-types.md` (*Queue Consumers / Processors*), montar o `TestingModule` com infraestrutura real de dados e mídia (`ConfigModule.forRoot({ isGlobal: true, load: [storageConfig] })`, `TypeOrmModule.forRoot(createTestDataSource(ALL_ENTITIES).options)`, `TypeOrmModule.forFeature([Video])`, `StorageModule` e `providers: [MediaProbeService, VideoProcessor]`), **sem** registrar um consumidor BullMQ concorrente na fila compartilhada `video-processing` do Redis.
     - No teste de vídeo MP4 válido: gravar fixture real no MinIO e linha `Video` em PostgreSQL, invocar diretamente `await processor.process(makeJob(videoId))`, e validar no PostgreSQL e no MinIO os metadados extraídos pelo `ffprobe` e o JPEG gerado pelo `ffmpeg` dentro do próprio processo Jest.
     - No teste de bytes corrompidos: gravar payload inválido no MinIO, invocar `await processor.process(makeJob(videoId, 1, 3))` capturando o `UnrecoverableError` real lançado pelo `ffprobe`, invocar em seguida `await processor.onFailed(makeJob(videoId, 1, 3), err)` e validar `status === VideoStatus.FAILED` e `error_reason` preenchido no PostgreSQL.
     - Adicionar também caso de integração para vídeo cujo objeto não existe no MinIO (`NoSuchKey` via `headObject` → `UnrecoverableError` → `onFailed` marca `failed`).
   - **Renomeação de sufixos (`git mv`):**
     - `git mv nestjs-project/src/videos/videos.module.spec.ts nestjs-project/src/videos/videos.module.integration-spec.ts`
     - `git mv nestjs-project/src/worker/worker.module.spec.ts nestjs-project/src/worker/worker.module.integration-spec.ts`
   - **Cobertura unitária complementar:**
     - `src/common/filters/domain-exception.filter.spec.ts`: incluir `mockSetHeader = jest.fn()` no mock de `Response` e adicionar teste verificando que `VideoRangeNotSatisfiableException(9722)` injeta `Content-Range: bytes */9722` via `res.setHeader` e retorna `416 VIDEO_RANGE_NOT_SATISFIABLE`.
     - `src/videos/media-probe.service.spec.ts`: cobrir dimensões/codec ausentes em `parseProbeOutput`, fallback de `duration` a partir do stream quando `format.duration` está ausente, fallback de `extractThumbnailJpeg` para `seekSeconds = 0` / rejeição de buffer sem magic bytes JPEG `0xFF 0xD8`, e classificação de erro transitório vs permanente (`InvalidVideoMediaError`) via `probeVideo`.
     - `src/videos/videos.service.spec.ts`: cobrir caminho feliz e validações de `presignPart` (incluindo `partNumber < 1` e `partNumber > totalParts` e `404`), `findByShortCode` (`ready` vs `draft`/`processing` e `404`), `openVideoStream` (com `Range` `206` e sem `Range` `200`), `openVideoDownload` e `openThumbnailStream`.
3. **Qualidade Local e Aferição de Cobertura:**
   - Executar no container `nestjs-api`:
     - `npm run test:cov` (confirmar cobertura de statements e branches `>= 80%–85%` em `media-probe.service.ts`, `videos.service.ts`, `video.processor.ts` e `domain-exception.filter.ts`, executando 2 vezes seguidas `video.processor.integration-spec.ts` com `video-worker` ligado para provar 0% de flakiness/corrida).
     - `npm run test:integration` (confirmar que `videos.module.integration-spec.ts` e `worker.module.integration-spec.ts` rodam na suíte de integração).
     - `npx tsc --noEmit && npm run lint`

#### 5.3.4. Matriz de Confronto com `docs/desafio/avaliacao.md` (Gate Bloqueante)

| Ponto da Avaliação (`avaliacao.md`) | Verificação Exigida | Resultado Esperado |
| :--- | :--- | :--- |
| **Q12 (Erro 1) / Seção 5.3:** Eliminar disputa com `video-worker` em `video.processor.integration-spec.ts` | `npm run test:cov` com container `video-worker` rodando em paralelo | `MediaProbeService` executado 100% dentro do processo Jest; branch coverage `>= 85%` |
| **Q12 (Erro 2) / Seção 5.3:** Sufixos `*.integration-spec.ts` nos testes de módulo com conexões reais | `ls src/videos/videos.module.*` e `ls src/worker/worker.module.*` + `npm run test:integration` | Ambos renomeados para `*.integration-spec.ts` e aprovados |
| **Q12 (Erro 3):** Cobertura unitária de `VideosService` e `DomainExceptionFilter` | Saída de `npm run test:cov` | `domain-exception.filter.ts` em `100%`; `videos.service.ts` com branches `>= 80%` |

#### 5.3.5. Commit Atômico do ITEM-03
- Atualizar `docs/desafio/progresso-ajustes-finais.md` (`ITEM-03` = `completed`, `Item Atual` = `ITEM-04`).
- **Mensagem do Commit:** `test(videos): elimina corrida no teste do worker, ajusta sufixos e amplia cobertura`

---

### ITEM-04 — Resiliência Transacional, RFC 5987 no Download e Desacoplamento Modular

#### 5.4.1. Diagnóstico na `avaliacao.md` (Seção 5.4 + Q07, Q08, Q09 e Q11)
- **Q11 (Erro 1) / Seção 5.4:** `VideosModule` registrava `TypeOrmModule.forFeature([Video, Channel])` e `VideosService` injetava `@InjectRepository(Channel)` diretamente (enquanto `ChannelsModule` registrava `Video` e `WorkerModule` registrava `[Video, Channel, User]` em `forFeature`), quebrando o encapsulamento modular estabelecido em `SI-02.15`.
- **Q09 (Erro 1 e 2) / Seção 5.4:**
  1. Em `completeUpload`, `VideosService` persistia `status = 'processing'` e `upload_id = null` antes de `videoQueue.add(...)`; uma falha momentânea do Redis deixava o vídeo órfão em `processing` sem job na fila e sem possibilidade de retry (`409`).
  2. `completeUpload` e `abortUpload` faziam `SELECT` prévio sem transição atômica condicional (`WHERE id = :id AND status = 'draft'`), permitindo corrida onde `abortUpload` apagava o registro enquanto `completeUpload` montava um objeto órfão de até 10 GiB no S3.
- **Q08 (Erro 2) / Seção 5.4:** `sanitizeAttachmentFilename` mantinha caracteres Unicode fora de Latin-1 diretamente em `filename="..."`, fazendo o Node.js lançar `TypeError [ERR_INVALID_CHAR]` (`HTTP 500`) no download de vídeos com travessão `—`, aspas curvas `“”` ou emojis no nome original.
- **Q07 (Erro 1):** `isUniqueViolation` repetia 5 vezes qualquer erro PostgreSQL `23505`, mesmo quando a constraint violada não era `short_code`.

#### 5.4.2. Escopo Cirúrgico de Arquivos
- `nestjs-project/src/channels/channels.service.ts`
- `nestjs-project/src/channels/channels.module.ts`
- `nestjs-project/src/channels/channels.service.integration-spec.ts`
- `nestjs-project/src/videos/videos.module.ts`
- `nestjs-project/src/worker/worker.module.ts`
- `nestjs-project/src/videos/videos.service.ts`
- `nestjs-project/src/videos/videos.service.spec.ts`
- `nestjs-project/src/videos/videos.service.integration-spec.ts`
- `nestjs-project/test/videos-download.e2e-spec.ts`

#### 5.4.3. Ciclo TDD — Passo a Passo

1. **Fase RED (Escrever testes que falham primeiro):**
   - **`channels.service.integration-spec.ts`:** Adicionar testes para `channelsService.findByUserId(userId)` (retorna o `Channel` existente ou `null` quando o usuário não possui canal).
   - **`videos.service.spec.ts`:**
     - Substituir o provider mockado `getRepositoryToken(Channel)` por `ChannelsService` (`{ findByUserId: jest.fn() }`) — falha imediatamente enquanto `VideosService` ainda injetar `@InjectRepository(Channel)`.
     - Testar resiliência de fila em `completeUpload`: quando `videoQueue.add` rejeita (ex.: `new Error('Redis connection lost')`), o serviço reverte atomicamente `status` de `processing` para `draft` (`WHERE id = :id AND status = 'processing'`), propaga o erro, e uma segunda chamada de retry a `completeUpload` (encontrando `status === 'draft'` e `upload_id === null`, mas objeto já montado e verificado por `headObject` no S3) pula `completeMultipartUpload`, transiciona atomicamente `draft → processing` e publica o job com sucesso (`200`).
     - Testar corrida `completeUpload` vs `abortUpload`: se o `UPDATE ... WHERE id = :id AND status = 'draft'` retornar `affected === 0` porque `abortUpload` removeu o vídeo concorrentemente, `completeUpload` deleta o objeto recém-montado no S3 (`deleteObject`) para não deixar arquivo órfão e lança `VideoNotFoundException` (ou `InvalidVideoStateException` se outro `completeUpload` já tiver transicionado).
     - Testar `openVideoDownload` com `original_filename = 'Aula 01 — Introdução “IA” 🎬.mp4'`: asserir que `contentDisposition` contém apenas caracteres ASCII imprimíveis (`^[\x20-\x7E]+$`), inclui fallback `filename="..."` seguro **e** `filename*=UTF-8''...` codificado conforme RFC 5987, mantendo também compatibilidade com nomes ASCII simples (`attachment; filename="aula-final.mp4"; filename*=UTF-8''aula-final.mp4`).
     - Testar `insertDraftWithShortCodeRetry`: quando um erro `23505` traz `detail: 'Key (id)=(...) already exists.'` (ou `constraint` não relacionada a `short_code`), relança na primeira tentativa sem repetir 5 vezes; quando traz `detail: 'Key (short_code)=(...) already exists.'`, faz retry normalmente.
   - **`test/videos-download.e2e-spec.ts`:** Adicionar cenário E2E real subindo um vídeo com `originalFilename: 'Aula 01 — Introdução “IA” 🎬.mp4'`, aguardando `ready` e executando `GET /videos/:shortCode/download` via `supertest` — confirmando `200 OK` (em vez de `500 ERR_INVALID_CHAR`), `Content-Disposition` com `filename=` ASCII + `filename*=UTF-8''...` e bytes íntegros.
   - Executar os testes no container `nestjs-api` e registrar as falhas esperadas (`RED`) em `docs/desafio/progresso-ajustes-finais.md`.
2. **Fase GREEN (Implementação Cirúrgica):**
   - **Desacoplamento Modular (`ChannelsModule` ↔ `VideosModule` ↔ `WorkerModule`):**
     - `src/channels/channels.service.ts`: adicionar `async findByUserId(userId: string): Promise<Channel | null> { return this.dataSource.getRepository(Channel).findOneBy({ user_id: userId }); }`.
     - `src/channels/channels.module.ts`: restaurar `TypeOrmModule.forFeature([Channel])` (removendo `Video`).
     - `src/videos/videos.module.ts`: usar `TypeOrmModule.forFeature([Video])` e importar `ChannelsModule` (removendo `Channel` de `forFeature`).
     - `src/worker/worker.module.ts`: declarar `entities: [Video, Channel, User]` em `TypeOrmModule.forRootAsync` (metadados relacionais da conexão raiz standalone) e manter apenas `TypeOrmModule.forFeature([Video])` para injeção de repositório.
     - `src/videos/videos.service.ts`: injetar `private readonly channelsService: ChannelsService` e chamar `await this.channelsService.findByUserId(userId)` em `initiateUpload`.
   - **Transição Atômica `draft → processing`, Retomada Pós-Falha do Redis e `abortUpload` Atômico (`src/videos/videos.service.ts`):**
     - Em `completeUpload`:
       1. Permitir entrada quando `video.status === VideoStatus.DRAFT` (se `video.upload_id !== null`, executar `completeMultipartUpload(video.storage_key, video.upload_id, dto.parts)`; se `video.upload_id === null`, significa tentativa anterior cujo objeto já foi montado no S3 antes de falha do Redis — prosseguir direto para `headObject(video.storage_key)`, lançando `InvalidVideoStateException` caso `headObject` indique `NotFound`).
       2. Validar `head.contentLength` (regras do `ITEM-01`).
       3. Executar transição atômica condicional via `QueryBuilder`:
          - `UPDATE videos SET status = 'processing', upload_id = NULL, size_bytes = :sizeBytes, updated_at = NOW() WHERE id = :id AND status = 'draft'` (adicionando `AND upload_id = :uploadId` quando `uploadId` não era nulo, ou `AND upload_id IS NULL` no caso de retry).
          - Se `affected !== 1`: consultar `findOneBy({ id: video.id })`; se `null` (abortado concorrentemente), executar `await this.storageService.deleteObject(video.storage_key)` e lançar `VideoNotFoundException(video.id)`; se existente, lançar `InvalidVideoStateException(current.status)`.
       4. Publicar na fila em bloco `try / catch`:
          - `await this.videoQueue.add(VIDEO_PROCESS_JOB, { videoId: video.id }, { jobId: video.id, attempts: 3, backoff: { type: 'exponential', delay: 1000 } })`.
          - Se `videoQueue.add` lançar erro: reverter atomicamente `UPDATE videos SET status = 'draft', updated_at = NOW() WHERE id = :id AND status = 'processing'` e relançar o erro para que o cliente possa repetir `POST /videos/:id/complete` assim que o Redis voltar.
     - Em `abortUpload`:
       1. Executar deleção condicional atômica `DELETE FROM videos WHERE id = :id AND status = 'draft'` verificando `affected === 1` (se `0`, reler estado para lançar `VideoNotFoundException` ou `InvalidVideoStateException`).
       2. Se `video.upload_id` existia, chamar `abortMultipartUpload(video.storage_key, video.upload_id)` (ignorando `NoSuchUpload`); caso `video.upload_id` fosse `null` (objeto já montado após falha prévia de fila), chamar `deleteObject(video.storage_key)` best-effort.
   - **Codificação RFC 6266 / RFC 5987 em `Content-Disposition` (`src/videos/videos.service.ts`):**
     - Criar helper `buildAttachmentContentDisposition(originalFilename: string): string`:
       - Extrair `base = path.basename(originalFilename).replace(/[\r\n]/g, ' ').trim() || 'video.mp4'`.
       - Gerar `asciiFallback` substituindo caracteres fora de `[\x20-\x7E]` ou `["\\;]` por `'_'` (com fallback `'video.mp4'` se vazio).
       - Gerar `encodedUtf8 = encodeURIComponent(base).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())`.
       - Retornar ``attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}``.
   - **Especificidade do retry `23505` em `short_code` (`src/videos/videos.service.ts`):**
     - Em `isShortCodeUniqueViolation(error)`: verificar `code === '23505'` **e**, caso `detail` ou `constraint` estejam presentes no erro do driver PostgreSQL, exigir que contenham `'short_code'`.
3. **Qualidade Local:**
   - Executar no container `nestjs-api`:
     - `npx jest src/channels/ src/videos/ src/worker/ --runInBand`
     - `npx jest --config ./test/jest-e2e.json test/videos-complete.e2e-spec.ts test/videos-upload-abort.e2e-spec.ts test/videos-download.e2e-spec.ts --runInBand`
     - `npx tsc --noEmit && npm run lint`

#### 5.4.4. Matriz de Confronto com `docs/desafio/avaliacao.md` (Gate Bloqueante)

| Ponto da Avaliação (`avaliacao.md`) | Verificação Exigida | Resultado Esperado |
| :--- | :--- | :--- |
| **Q11 (Erro 1) / Seção 5.4:** Desacoplamento `VideosModule` ↔ `ChannelsModule` | Inspeção de `videos.module.ts`, `channels.module.ts`, `worker.module.ts` + testes de módulo | Cada módulo de domínio registra apenas sua própria entidade em `TypeOrmModule.forFeature`; `VideosService` usa `ChannelsService.findByUserId` |
| **Q09 (Erro 1 e 2) / Seção 5.4:** Transição atômica `draft → processing` e compensação se Redis falhar | `videos.service.spec.ts` + `videos.service.integration-spec.ts` | Falha em `videoQueue.add` reverte para `draft` e permite retry limpo; corrida com `abortUpload` não deixa objeto órfão no S3 |
| **Q08 (Erro 2) / Seção 5.4:** `Content-Disposition` compatível com RFC 5987 (`filename*`) sem `ERR_INVALID_CHAR` | `videos.service.spec.ts` + `test/videos-download.e2e-spec.ts` | Download de arquivo com `—`, `“”` e emoji responde `200 OK` com `filename` ASCII + `filename*=UTF-8''...` |
| **Q07 (Erro 1):** Retry `23505` restrito à coluna `short_code` | `videos.service.spec.ts` | Violação `23505` em outra coluna falha imediatamente na 1ª tentativa |

#### 5.4.5. Commit Atômico do ITEM-04
- Atualizar `docs/desafio/progresso-ajustes-finais.md` (`ITEM-04` = `completed`, `Item Atual` = `ITEM-05`).
- **Mensagem do Commit:** `fix(videos): garante transicao atomica resiliente, RFC 5987 no download e desacopla ChannelsModule`

---

### ITEM-05 — Fidelidade Nativa da Fundação de IA no Google Antigravity

#### 5.5.1. Diagnóstico na `avaliacao.md` (Seção 5.5 + Q16)
- **Q16 (Erro 1) / Seção 5.5:** `.agents/mcp_config.json` na raiz de `.agents/` não é descoberto pelo Antigravity (que descobre `mcp_config.json` apenas em `~/.gemini/config/mcp_config.json` — proibido por ser fora do projeto — ou empacotado em plugins `plugins/<plugin_name>/mcp_config.json`), além de omitir o servidor `context7`.
- **Q16 (Erro 2) / Seção 5.5:** As skills portadas em `.agents/skills/` mantiveram instruções literais de invocação das tools internas exclusivas do Claude Code (`Agent` com `subagent_type`, `AskUserQuestion`, `TaskCreate`, `TaskUpdate`, `mcp__context7__resolve-library-id`, `mcp__context7__query-docs`, `Bash`, `Read`, `Edit`, `Write`, `Glob`, `Grep`), e os arquivos `.agents/agents/*.md` mantiveram frontmatter `tools: Read, Grep, Glob` do Claude Code sem instrução de registro via `define_subagent` + `invoke_subagent`.
- **Q16 (Erro 3):** Ausência de `next-frontend/AGENTS.md` simétrico a `next-frontend/CLAUDE.md`.

#### 5.5.2. Desenho Cirúrgico Respeitando o Confinamento ao Projeto
1. **Plugin local do workspace (`.agents/plugins/streamtube-mcp/` + `.agents/plugins.json`):**
   - Conforme a especificação oficial do Antigravity (`agy-customizations` → `docs/plugins.md`, `docs/json_configs.md` e `docs/mcp_servers.md`), criar dentro do projeto:
     - `.agents/plugins/streamtube-mcp/plugin.json` (contendo exclusivamente campos válidos do schema oficial: `name`, `displayName`, `version`, `description`).
     - `.agents/plugins/streamtube-mcp/mcp_config.json` declarando **ambos** os servidores exigidos pelo enunciado (`postgres` via `npx -y @modelcontextprotocol/server-postgres postgresql://streamtube:streamtube@localhost:5432/streamtube` e `context7` via `npx -y @upstash/context7-mcp`).
     - `.agents/plugins/streamtube-mcp/README.md` documentando o propósito do bundle local.
     - `.agents/plugins.json` registrando `{ "entries": [{ "path": ".agents/plugins" }] }`.
   - Remover via `git rm` o arquivo inerte `.agents/mcp_config.json` (preservando `.mcp.json` na raiz para compatibilidade com Claude Code).
2. **Alinhamento das primitivas nas skills de `.agents/skills/` e definições de `.agents/agents/`:**
   - Mapear sistematicamente nas skills de workflow em `.agents/skills/` (sem tocar em `.claude/skills/`):
     - `Agent` + `subagent_type: <custom>` (`plan-reader`, `decisions-reader`, `decisions-detail-reader`, `decisions-correlator`, `phases-reader`, `inventory-digest-reader`) → registro via `define_subagent` (lendo as instruções de `.agents/agents/<name>.md` como `SystemPrompt`, `EnableWriteTools: false`) + disparo concorrente via `invoke_subagent`.
     - `Agent` + `subagent_type: Explore` → `invoke_subagent` com `TypeName: "research"`.
     - `Agent` + `subagent_type: general-purpose` (execução de testes em `implement`) → `invoke_subagent` com `TypeName: "self"` (instruindo leitura de `{target-subproject}/AGENTS.md`).
     - `AskUserQuestion` → `ask_question`.
     - `TaskCreate` / `TaskUpdate` → `update_steps` (e `update_focus`).
     - `mcp__context7__resolve-library-id` / `mcp__context7__query-docs` → `call_mcp_tool` (`ToolName: "resolve-library-id"` e `ToolName: "query-docs"` no servidor MCP `context7` / `streamtube-mcp_context7`).
     - `Read` / `Edit` / `Write` / `Bash` / `Grep` / `Glob` → `read_file` / `edit_file` / `write_file` / `run_command` / `grep_search` / `find_by_name`.
   - Atualizar o cabeçalho/frontmatter dos prompts em `.agents/agents/*.md` removendo a chave exclusiva do Claude Code `tools: Read, Grep, Glob` e documentando seu uso como `SystemPrompt` para `define_subagent` com ferramentas somente-leitura (`read_file`, `grep_search`, `find_by_name`).
3. **Simetria do Monorepo (`next-frontend/AGENTS.md`):**
   - Criar `next-frontend/AGENTS.md` espelhando fielmente `next-frontend/CLAUDE.md` com terminologia adaptada para o Antigravity (`run_command` com `WaitMsBeforeAsync` / `IsDaemon` para processos em background e referências a `AGENTS.md`).

#### 5.5.3. Escopo Cirúrgico de Arquivos
- `.agents/plugins.json` *(novo)*
- `.agents/plugins/streamtube-mcp/plugin.json` *(novo)*
- `.agents/plugins/streamtube-mcp/mcp_config.json` *(novo)*
- `.agents/plugins/streamtube-mcp/README.md` *(novo)*
- `.agents/mcp_config.json` *(removido via `git rm`)*
- `.agents/agents/*.md` *(6 arquivos de definição de sub-agents)*
- `.agents/skills/{plan-pipeline,plan-context,plan-validate,plan-resolve,plan-build,plan-test-specs,implement,research,decide,screen-inventory,plan-phase,implement-phase,generate-test-guide,plan-rule-author}/**` *(apenas arquivos `.md` que referenciam tools exclusivas do Claude Code)*
- `next-frontend/AGENTS.md` *(novo)*

#### 5.5.4. Ciclo TDD (Verificação Automatizada de Conformidade) — Passo a Passo

1. **Fase RED (Auditoria Automatizada Pré-ajuste):**
   - Executar verificação automatizada em memória via Node dentro de `nestjs-api` (ou busca estruturada sobre o repositório montado) validando:
     1. Existência e validade JSON de `.agents/plugins.json`, `.agents/plugins/streamtube-mcp/plugin.json` (apenas chaves permitidas pelo loader do Antigravity) e `.agents/plugins/streamtube-mcp/mcp_config.json` contendo `mcpServers.postgres` e `mcpServers.context7`;
     2. Ausência do arquivo órfão `.agents/mcp_config.json`;
     3. Zero ocorrências residuais de `AskUserQuestion`, `TaskCreate`, `TaskUpdate`, `mcp__context7__`, `subagent_type:` ou frontmatter `tools: Read, Grep, Glob` em `.agents/skills/**` e `.agents/agents/**`;
     4. Existência de `next-frontend/AGENTS.md`;
     5. Intactude de `.claude/**` e `.mcp.json` (`git diff .claude/ .mcp.json` vazio).
   - Confirmar que todos os itens (1)–(4) falham no estado inicial (`RED`) e registrar em `docs/desafio/progresso-ajustes-finais.md`.
2. **Fase GREEN (Implementação Cirúrgica):**
   - Criar `.agents/plugins/streamtube-mcp/{plugin.json,mcp_config.json,README.md}` e `.agents/plugins.json`; remover `.agents/mcp_config.json`.
   - Adaptar cirurgicamente as referências de ferramentas nos arquivos `.agents/skills/**` e `.agents/agents/*.md`.
   - Criar `next-frontend/AGENTS.md`.
3. **Verificação Pós-Implementação:**
   - Reexecutar a auditoria automatizada dos 5 critérios acima confirmando `0` violações (`GREEN`), além de consultar o inventário de plugins do Language Server do Antigravity (somente-leitura, sem gravar em `/tmp` nem fora do workspace) quando disponível na sessão para confirmar a descoberta do plugin `streamtube-mcp`.

#### 5.5.5. Matriz de Confronto com `docs/desafio/avaliacao.md` (Gate Bloqueante)

| Ponto da Avaliação (`avaliacao.md`) | Verificação Exigida | Resultado Esperado |
| :--- | :--- | :--- |
| **Q16 (Erro 1) / Seção 5.5:** `mcp_config.json` (`postgres` + `context7`) empacotado em plugin válido do Antigravity dentro do projeto | Validação de schema de `.agents/plugins/streamtube-mcp/{plugin.json,mcp_config.json}` + `.agents/plugins.json` | JSONs válidos, apenas chaves suportadas em `plugin.json`, `postgres` + `context7` declarados, `.agents/mcp_config.json` removido |
| **Q16 (Erro 2) / Seção 5.5:** Primitivas nativas do Antigravity em `.agents/skills/` e `.agents/agents/` | Busca exaustiva em `.agents/skills/` e `.agents/agents/` | Zero referências a `AskUserQuestion`, `TaskCreate`, `TaskUpdate`, `mcp__context7__*` ou `subagent_type:`; mapeadas para `define_subagent`/`invoke_subagent`, `ask_question`, `update_steps` e `call_mcp_tool` |
| **Q16 (Erro 3):** Simetria em `next-frontend/` | Existência e coerência de `next-frontend/AGENTS.md` | Presente e alinhado a `next-frontend/CLAUDE.md` |
| **Confinamento & Compatibilidade Base:** Zero alterações fora do projeto e `.claude/` intacto | `git status --short` + `git diff .claude/ .mcp.json` | Zero arquivos fora da raiz do repositório; `.claude/` e `.mcp.json` 100% preservados |

#### 5.5.6. Commit Atômico do ITEM-05
- Atualizar `docs/desafio/progresso-ajustes-finais.md` (`ITEM-05` = `completed`, `Item Atual` = `GATE-FINAL`).
- **Mensagem do Commit:** `chore(agents): empacota MCP em plugin local e alinha primitivas nativas do Antigravity`

---

## 6. GATE-FINAL — *Definition of Done* Completa, Confronto Global e Integração

Somente após os 5 commits atômicos (`ITEM-01` a `ITEM-05`) estarem concluídos e verificados individualmente:

1. **Execução Integral da *Definition of Done* Técnica (`nestjs-project/`):**
   - `docker compose -f nestjs-project/compose.yaml up -d`
   - `docker compose -f nestjs-project/compose.yaml ps` → todos os **6 serviços** saudáveis/operacionais (`nestjs-api`, `video-worker`, `db`, `minio`, `redis`, `mailpit`).
   - `docker compose -f nestjs-project/compose.yaml exec -T nestjs-api npm test` → **100% das suítes unitárias + integração verdes**.
   - `docker compose -f nestjs-project/compose.yaml exec -T nestjs-api npm run test:integration` → **100% das suítes de integração verdes** (incluindo `videos.module.integration-spec.ts`, `worker.module.integration-spec.ts` e `video.processor.integration-spec.ts` determinístico).
   - `docker compose -f nestjs-project/compose.yaml exec -T nestjs-api npm run test:e2e` → **100% das suítes E2E verdes** (incluindo reconciliação de tamanho S3, `416` em `InvalidRange`, `uploadUrl` assinada para `http://localhost:9000` e download Unicode RFC 5987).
   - `docker compose -f nestjs-project/compose.yaml exec -T nestjs-api npx tsc --noEmit` → **código de saída `0`**.
   - `docker compose -f nestjs-project/compose.yaml exec -T nestjs-api npm run lint` → **código de saída `0`**.
   - `docker compose -f nestjs-project/compose.yaml exec -T nestjs-api npm run build` → **código de saída `0`** (`dist/main.js` e `dist/worker.main.js` gerados).
2. **Auditoria Final de Fronteira, Artefatos e Git Flow:**
   - Verificar que nenhum diretório temporário `.tmp-test/` restou no workspace.
   - Executar `git diff --name-only feature/implementa-desafio-dev...HEAD` e confirmar:
     - **Zero** alterações em `docs/decisions/*` ou `docs/phases/phase-03-videos/*` (preservando `validation.md` `clean` e `sources_mtime` intactos);
     - **Zero** alterações em `.claude/*` ou `.mcp.json`;
     - **Zero** commits na branch `main` (`git rev-parse main` inalterado);
     - **Todos** os arquivos modificados pertencem estritamente à raiz `mba-ia-greenfield-project/` e seus subdiretórios.
3. **Fechamento do Arquivo de Controle e Integração Git Flow:**
   - Atualizar `docs/desafio/progresso-ajustes-finais.md` com `Status Geral: completed`, `GATE-FINAL: completed` e o resumo numérico das suítes executadas.
   - **Commit Final de Fechamento:** `docs(desafio): conclui verificacao global dos ajustes finais`
   - Integrar `bugfix/ajustes-finais-avaliacao` de volta na branch de desenvolvimento (`feature/implementa-desafio-dev`) via `git checkout feature/implementa-desafio-dev && git merge --no-ff bugfix/ajustes-finais-avaliacao` (somente quando autorizado pelo usuário ou ao concluir a execução completa).
