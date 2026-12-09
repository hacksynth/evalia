# Changelog

All notable changes to **Evalia** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.0] - 2026-12-09

Server and clients (desktop + Android). Long-running AI work moves to a background job queue.

### Added
- Background job worker: the web process now consumes the Postgres `background_jobs` queue (`FOR UPDATE SKIP LOCKED`) with configurable concurrency, lock heartbeats, exponential-backoff retries and recovery of jobs left running by a crashed or redeployed process. Configure with `EVALIA_WORKER_MODE`, `EVALIA_WORKER_CONCURRENCY`, `EVALIA_WORKER_POLL_MS` and `EVALIA_JOB_STALE_SECONDS`.
- Source import can run in the background: send `Prefer: respond-async` (or `?async=1`) to `POST /api/subjects/:id/sources` to get `202` with a job id, then poll the new `GET /api/jobs/:jobId`. Requests without it still parse inline, so 0.4.x clients are unaffected. The web workspace uses the async path, so large PDFs no longer hold the upload request open.
- SDK: `queueSourceImport`, `getJob` and `waitForJob`.
- Concept-tree generation (`POST /api/subjects/:id/tree/generate`) and exam grading (`POST /api/exams/:examId/submit`) also accept `Prefer: respond-async` and run as `generate_concept_tree` / `grade_exam` jobs; the web app uses this, and the exam room shows a grading screen you can leave and come back to.
- SDK: `importSource` (URL, text or file) and `runConceptTreeGeneration` queue on the background worker and wait for the job, falling back to the inline response on older servers; plus `queueSourceUpload`, `queueConceptTreeGeneration`, `finishSourceImport`, `waitForJobSuccess` and `isQueuedJobResponse`.
- Desktop Quick Capture and mobile Capture import in the background and show parse progress; the mobile subject screen generates the concept tree as a job. The desktop native file upload sends `Prefer: respond-async`.

### Changed
- Concept-tree nodes are written in one transaction, so a failed generation never leaves half a tree.
- Exam grading resumes after a crash without re-grading questions or duplicating FSRS mistake items; submitted answers are saved before grading starts. If grading fails for good the exam returns to in-progress with answers kept, so it can be submitted again.

## [client-0.4.1] - 2026-12-08

Clients only (desktop + Android); the server stays at 0.4.0.

### Fixed
- Android launcher icon: the adaptive icon foreground is now just the Evalia mark inside the safe zone (it previously reused the full rounded-square icon, so launchers showed a cropped tile inside a tile). Added a monochrome layer for Android 13+ themed icons; the app icon is now an opaque full-bleed square and the splash mark is smaller.

### Changed
- Android APKs are now signed with a release keystore instead of the debug key. Uninstall a 0.4.0 debug build before installing 0.4.1.
- Desktop builds are now signed for the Tauri updater and publish `latest.json`, so desktop auto-update works from this version on.

## [0.4.0] - 2026-12-08

### Security
- Remote URL fetches (web import, template URL import) now follow redirects manually and re-validate every hop, and re-check resolved addresses at socket-connect time to block DNS rebinding. The private-address blocklist now covers CGNAT, documentation/benchmark ranges, multicast, reserved, NAT64, 6to4 and every IPv4-mapped IPv6 form. Remote template bodies are size-limited while streaming.
- Production startup refuses missing, placeholder or short `BETTER_AUTH_SECRET` / `EVALIA_ENCRYPTION_KEY` (bypass for throwaway trials: `EVALIA_ALLOW_INSECURE_SECRETS=true`).
- SSO accounts are only treated as email-verified when the IdP sends `email_verified: true`.
- New `EVALIA_ADMIN_EMAIL` allowlist: when set, only listed emails become admin and other sign-ups are refused until an admin exists, so a fresh public instance can't be claimed by the first visitor.
- Per-user rate limit on AI-backed endpoints (`EVALIA_AI_RATE_LIMIT_PER_MINUTE`, default 30).
- `/api/health` only returns status and version to non-admins.
- Docker Compose publishes Postgres on `127.0.0.1` by default (`POSTGRES_BIND`).
- `local_single_user` mode logs a prominent warning at startup.

### Fixed
- CI/Release: upgrade `actions/checkout` to v6, which supports this repository's SHA-256 object format (v4 failed every run at checkout).
- Release: `latest` image tag is no longer moved by prerelease tags.
- Auto-migration failures now stop the server instead of serving on an unmigrated schema; concurrent replicas serialize migrations with a Postgres advisory lock.
- Workspace package versions aligned to 0.3.0; `/api/health` reports the root package version.

### Added
- Native clients: Tauri v2 desktop app (`apps/desktop`: macOS, Windows, Linux) and Expo mobile app (`apps/mobile`), with client auth protocol, QR / 6-character pairing and the shared `@evalia/sdk`.
- `release-clients.yml`: client releases on `client-v*` tags (desktop installers, Android APK, optional EAS builds, SHA256SUMS); `apps/mobile/eas.json`.
- CI jobs for the clients (SDK, desktop UI, mobile) and the desktop Rust crate (fmt, clippy, test).
- Evalia brand logo, favicon and PWA icons.
- Biome linting (`pnpm lint`) in CI.
- Unit tests for SSRF guards, secret validation and rate limiting.

### Changed
- Dependency upgrades: AI SDK 7 and providers, Zod 4, drizzle-orm 0.45, unpdf 2.2, lucide-react, KaTeX 0.19, and current major versions of the GitHub Actions used in CI/release.

## [0.3.0] - 2026-12-08

### Added
- **Computerized Adaptive Testing (CAT) Diagnostic Mode**:
  - 2PL IRT Bayesian EAP ability estimation ($\theta$, $SE$) and maximum Fisher information item selection (`packages/core/src/cat.ts`).
  - Interactive CAT Focus Stage (`/exams/cat/[sessionId]`) with live $\theta \pm SE$ convergence trajectory SVG chart, per-concept baseline calibration, and automatic mistake sync to FSRS.
- **Read-Only Subject/Deck Sharing & Community Templates**:
  - Privacy-safe `evalia.template.v1` sanitizer and 4 curated built-in starter templates (`packages/core/src/templates.ts`).
  - Public unauthenticated read-only share showcase & 1-click clone (`/share/[slug]`) and Community Templates Hub (`/templates`) supporting built-in templates, instance shares, `.json` upload, and SSRF-guarded remote URL import.
- **Mobile PWA & Offline Flashcard Sync**:
  - Web App Manifest (`/manifest.webmanifest`), vector icons, Service Worker (`/sw.js`), and `/offline` fallback page.
  - IndexedDB offline practice queue caching, touch swipe gestures, mobile bottom navigation bar, and idempotent batch FSRS replay (`/api/practice/sync` with `client_review_id`).
- **Enterprise / Campus OIDC SSO**:
  - Dynamic Better Auth `genericOAuth` integration supporting both environment variables (`EVALIA_OIDC_*`) and zero-restart Admin Settings UI configuration (`sso_providers`) for Keycloak, Microsoft Entra ID, Okta, Auth0, Authentik, Casdoor, and generic OIDC discovery with PKCE (S256) and email domain allowlists.
- **Repository & Build Artifacts**:
  - GitHub Actions CI, multi-arch GHCR container publishing (`linux/amd64`, `linux/arm64`), standalone release tarballs, community template catalog exports, SHA-256 checksums, and automatic Drizzle DB migration on container startup (`EVALIA_AUTO_MIGRATE=true`).

## [0.2.0] - 2026-12-08

### Added
- **OAuth Login**: GitHub and Google OAuth via Better Auth `socialProviders`.
- **Object Storage Adapter**: Zero-dependency AWS SigV4 `S3StorageAdapter` supporting S3, Cloudflare R2, and MinIO alongside `LocalStorageAdapter`.
- **Advanced Document Parsers**: `MultimodalVisionPdfParser` (for scanned PDFs, complex LaTeX formulas, and images) and `ExternalHttpParser` (Docling, MinerU, and generic HTTP parsers).
- **Data Interoperability**: Anki `.apkg`, Markdown, and JSON question bank import/export, plus full-subject backup and restore.
- **Learning Analytics**: 30-day FSRS forgetting curve projection, 12-week review activity heatmap, 14-day review load forecast, and historical exam score trends (`/analytics`).

## [0.1.0] - 2026-12-08

### Added
- Initial monorepo architecture (`apps/web`, `packages/{db,core,ai,parsers}`) with PostgreSQL 17 + `pgvector` and Vercel Geist design system (light/dark, EN & zh-CN).
- End-to-end Learn (`Knowledge Concept Tree`, Hybrid RAG structured lessons, Context AI Tutor), Spaced Practice (`ts-fsrs`, 5 question formats, AI Concept Variants, Rubric short-answer feedback), and Exams (blueprint assembly, timed exam room, Rubric AI grading, Knowledge Tree diagnostics, automatic FSRS mistake feedback).
