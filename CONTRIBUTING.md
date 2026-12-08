# Contributing to Evalia

Thank you for your interest in contributing to **Evalia**!

## Development Setup

### Prerequisites
- Node.js `>= 20` (Node 22 recommended)
- `pnpm` `10.6.5` (via `corepack enable`)
- Docker & Docker Compose (for local PostgreSQL 17 + `pgvector`)

### Quick Start

```bash
git clone https://github.com/hacksynth/evalia.git
cd evalia
pnpm install
cp .env.example .env

# Start PostgreSQL 17 + pgvector
docker compose up -d postgres

# Push Drizzle schema to PostgreSQL
pnpm db:push

# Start local development server
pnpm dev
```

## Monorepo Architecture

| Package | Responsibility |
| :--- | :--- |
| `apps/web` | Next.js App Router frontend, Server Components, API routes, PWA |
| `packages/core` | Pure domain engines (FSRS, Dual-Layer Mastery, CAT 2PL IRT, Anki/Backup codecs, Offline Sync, OIDC helpers) |
| `packages/db` | Drizzle ORM schema, SQL migrations, AES-256-GCM encryption, job queue |
| `packages/ai` | BYOK provider registry, role-based routing, Zod structured output schemas |
| `packages/parsers` | Pluggable document parsers (PDF, Vision PDF, Docling/MinerU, Markdown, TXT, URL + SSRF guard) |

## Pull Request Checklist

Before opening a PR, please ensure:
1. **Tests pass**: `pnpm test`
2. **Types pass**: `pnpm typecheck`
3. **Production build succeeds**: `pnpm build`
4. **Database changes**: If you modified `packages/db/src/schema.ts`, generate the migration with `pnpm db:generate` and commit the resulting SQL + meta snapshot.
5. **Internationalization**: Keep both `apps/web/src/messages/en.json` and `apps/web/src/messages/zh-CN.json` in sync.
6. **Design system**: Follow the Vercel Geist design tokens and component rules in [DESIGN.md](./DESIGN.md).
7. **Security**: Enforce server-side `userId` tenant scoping on all queries, validate external inputs with Zod, and guard external URL fetches with `assertSafeExternalUrl`.

## License

By contributing to Evalia, you agree that your contributions will be licensed under the [Apache License 2.0](./LICENSE).
