<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/brand/logo-dark.svg">
    <img src="./docs/images/brand/logo.svg" alt="Evalia" height="64">
  </picture>
</h1>

[![CI](https://github.com/hacksynth/evalia/actions/workflows/ci.yml/badge.svg)](https://github.com/hacksynth/evalia/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/hacksynth/evalia?display_name=tag)](https://github.com/hacksynth/evalia/releases)
[![GHCR](https://img.shields.io/badge/ghcr.io-hacksynth%2Fevalia-171717?logo=docker&logoColor=white)](https://github.com/hacksynth/evalia/pkgs/container/evalia)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)

**Open-source AI-native platform for learning, spaced practice, and exams.**

[简体中文](./README.zh-CN.md) · [Architecture](./ARCHITECTURE.md) · [Design System](./DESIGN.md) · [Changelog](./CHANGELOG.md)

![Evalia Tri-Pane Study Workspace](./docs/images/en/study-workspace.png)

---

## Why Evalia?

Modern studying is fragmented across PDF readers, note apps, flashcard decks, and quiz banks. Evalia unifies **Learning**, **Spaced Practice**, and **Exams** around a single **Knowledge Concept Tree** with source citations and forgetting-aware mastery tracking:

- **Dual Content Entry & Advanced Parsers**: Upload `PDF`, `Images`, `Markdown`, `TXT`, or `Web URL` with built-in text extraction, **Multimodal Vision LLM** parsing for scanned PDFs/LaTeX formulas, or pluggable external **Docling / MinerU** HTTP parsers—or describe a learning goal to generate a structured curriculum.
- **Learn**: Structured AI-generated/editable lessons anchored to source excerpts, paired with a context-aware AI Tutor (highlight-to-ask, Feynman explanation checks, 1-click convert weak points into practice cards).
- **Spaced Practice (`ts-fsrs`)**: Multi-format active recall (flashcards, single/multiple choice, fill-in-the-blank, short answer with AI rubric feedback) plus **AI Concept Variants** to prevent rote memorization.
- **Exams & CAT Adaptive Diagnostics**: Blueprint mock exams with objective + Rubric-based AI subjective grading, plus **2PL IRT Computerized Adaptive Testing (CAT)** baseline diagnostics with live $\theta \pm SE$ convergence charts and automatic mistake feedback into your FSRS queue.
- **Read-Only Sharing & Community Templates**: Publish privacy-safe read-only Subject/Deck share links (`/share/<slug>`), browse curated built-in starter templates, or import community packs from `.json` or remote URLs in one click (`/templates`).
- **Mobile PWA & Offline Flashcard Sync**: Installable Progressive Web App with mobile bottom navigation, swipe gestures, IndexedDB cached flashcards, and idempotent offline FSRS batch sync (`/api/practice/sync`) upon reconnection.
- **Self-Host & Enterprise/Campus Ready**: Just 2 Docker containers (`evalia` + `pgvector/pgvector:pg17`) with optional GitHub/Google OAuth, **Enterprise/Campus OIDC SSO** (Keycloak, Entra ID, Okta, Auth0, Authentik, Casdoor, or generic OIDC with PKCE & email domain allowlists), and Local FS or S3 / Cloudflare R2 / MinIO object storage.
- **Data Interoperability & Learning Analytics**: Import/export Anki `.apkg`, Markdown, and JSON question banks, full-subject backup & restore, plus a Learning Analytics dashboard with 30-day FSRS forgetting curve projections, review workload heatmaps, and historical exam score trends.
- **BYOK & Model-Agnostic**: Native support for OpenAI, Anthropic, Google Gemini, OpenAI-compatible gateways (DeepSeek, OpenRouter), and local Ollama with role-based routing (`reasoning`, `fast`, `embedding`).

## Screenshots

| **Learn — Knowledge Tree, Lessons & Context AI Tutor** | **Spaced Practice — FSRS + AI Concept Variants** |
| :---: | :---: |
| ![Study Workspace](./docs/images/en/study-workspace.png) | ![Spaced Practice](./docs/images/en/spaced-practice.png) |

| **Exams — Rubric Grading & Closed-Loop Diagnostics (Dark)** | **Learning Analytics — Forgetting Curve & Review Heatmap** |
| :---: | :---: |
| ![Exam Diagnostics](./docs/images/en/exam-diagnostics.png) | ![Learning Analytics](./docs/images/en/learning-analytics.png) |

## Quick Start (Docker Compose)

### Option A: Prebuilt Multi-Arch Image (GHCR — Fastest)

```bash
cp .env.example .env
# Set BETTER_AUTH_SECRET and EVALIA_ENCRYPTION_KEY in .env (openssl rand -hex 32);
# the server refuses to start in production with the placeholder values
docker compose -f docker-compose.ghcr.yml up -d
```

### Option B: Build from Source

```bash
cp .env.example .env
# Set BETTER_AUTH_SECRET and EVALIA_ENCRYPTION_KEY in .env (openssl rand -hex 32);
# the server refuses to start in production with the placeholder values
docker compose up -d
```

Database migrations run automatically on container startup (`EVALIA_AUTO_MIGRATE=true`). Open [http://localhost:3000](http://localhost:3000). The first registered user automatically becomes the administrator. For zero-friction personal local use, set `EVALIA_AUTH_MODE=local_single_user` in `.env` (do not expose publicly).

## Release Artifacts

Every tagged release (`v*.*.*`) automatically publishes:
- **Multi-arch Container Image** (`linux/amd64`, `linux/arm64`): `ghcr.io/hacksynth/evalia:latest` (with SBOM & provenance attestations)
- **Standalone Node.js Bundle**: `evalia-v<version>-standalone.tar.gz` (includes Next.js standalone server, PWA assets, Drizzle SQL migrations, and `start.sh`)
- **Community Templates Catalog**: `evalia-v<version>-templates.json`
- **Checksums**: `SHA256SUMS.txt`

To package release artifacts locally:

```bash
pnpm build && pnpm release:artifacts
```

## Local Development

```bash
# Requires Node.js >= 20 and pnpm
pnpm install
cp .env.example .env

# Start PostgreSQL + pgvector
docker compose up -d postgres

# Push database schema
pnpm db:push

# Run dev server
pnpm dev
```

## Monorepo Structure

```text
evalia/
├── apps/web/             # Next.js App Router web application & API routes
├── packages/db/          # Drizzle ORM schema (PostgreSQL + pgvector), crypto, DB job queue
├── packages/core/        # FSRS scheduler wrapper, dual-layer mastery engine, objective grader
├── packages/ai/          # BYOK provider registry, role-based router, Zod schemas
└── packages/parsers/     # Pluggable DocumentParser interface & MD/TXT/URL/PDF parsers
```

## Documentation & Community

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System architecture, dual-layer mastery algorithm, PostgreSQL + pgvector schema, AI pipeline & roadmap.
- [DESIGN.md](./DESIGN.md) — Vercel Geist UI design system & CSS component specifications.
- [CHANGELOG.md](./CHANGELOG.md) — Release history and version notes.
- [CONTRIBUTING.md](./CONTRIBUTING.md) — Local development workflow and PR checklist.
- [SECURITY.md](./SECURITY.md) — Vulnerability disclosure and self-hosting hardening checklist.

## License

Licensed under the [Apache License 2.0](./LICENSE).
