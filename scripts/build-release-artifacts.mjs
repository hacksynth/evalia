#!/usr/bin/env node
/**
 * Builds self-contained release artifacts into ./release-artifacts/:
 *   1. evalia-v<version>-standalone.tar.gz   — Ready-to-run Node.js standalone server + PWA assets + Drizzle SQL migrations
 *   2. evalia-v<version>-templates.json      — Curated Evalia v0.3 community templates bundle
 *   3. SHA256SUMS.txt                        — Cryptographic checksums for all artifacts
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const rootPkg = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8"));
const version = process.env.RELEASE_VERSION?.replace(/^v/, "") || rootPkg.version;
const outDir = path.join(rootDir, "release-artifacts");
const stageDir = path.join(outDir, `evalia-v${version}-standalone`);

const standaloneDir = path.join(rootDir, "apps/web/.next/standalone");
const staticDir = path.join(rootDir, "apps/web/.next/static");
const publicDir = path.join(rootDir, "apps/web/public");
const migrationsDir = path.join(rootDir, "packages/db/drizzle");

if (!existsSync(standaloneDir)) {
  console.error("Missing Next.js standalone build. Run `pnpm build` first.");
  process.exit(1);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(stageDir, { recursive: true });

// 1. Assemble self-contained standalone runtime directory
cpSync(standaloneDir, stageDir, { recursive: true, verbatimSymlinks: true });
cpSync(staticDir, path.join(stageDir, "apps/web/.next/static"), { recursive: true });
if (existsSync(publicDir)) {
  cpSync(publicDir, path.join(stageDir, "apps/web/public"), { recursive: true });
}
cpSync(migrationsDir, path.join(stageDir, "packages/db/drizzle"), { recursive: true });
cpSync(path.join(rootDir, ".env.example"), path.join(stageDir, ".env.example"));
cpSync(path.join(rootDir, "LICENSE"), path.join(stageDir, "LICENSE"));
cpSync(path.join(rootDir, "README.md"), path.join(stageDir, "README.md"));

const startScript = `#!/usr/bin/env sh
set -eu
export NODE_ENV=production
export PORT="\${PORT:-3000}"
export HOSTNAME="\${HOSTNAME:-0.0.0.0}"
export EVALIA_AUTO_MIGRATE="\${EVALIA_AUTO_MIGRATE:-true}"
export EVALIA_MIGRATIONS_DIR="\$(cd "\$(dirname "\$0")" && pwd)/packages/db/drizzle"
exec node "\$(cd "\$(dirname "\$0")" && pwd)/apps/web/server.js"
`;
writeFileSync(path.join(stageDir, "start.sh"), startScript, { mode: 0o755 });

// 2. Pack standalone tarball
const tarballName = `evalia-v${version}-standalone.tar.gz`;
const tarballPath = path.join(outDir, tarballName);
execFileSync("tar", ["-czf", tarballPath, "-C", outDir, path.basename(stageDir)]);
rmSync(stageDir, { recursive: true, force: true });

// 3. Export curated community templates JSON artifact
const { BUILTIN_COMMUNITY_TEMPLATES } = await import("../packages/core/src/templates.ts");
const templatesName = `evalia-v${version}-templates.json`;
const templatesPath = path.join(outDir, templatesName);
writeFileSync(
  templatesPath,
  JSON.stringify(
    {
      schemaVersion: "evalia.template-catalog.v1",
      evaliaVersion: version,
      generatedAt: new Date().toISOString(),
      templates: BUILTIN_COMMUNITY_TEMPLATES,
    },
    null,
    2,
  ),
);

// 4. Generate SHA256SUMS.txt
function sha256(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

const checksumLines = [tarballName, templatesName].map(
  (name) => `${sha256(path.join(outDir, name))}  ${name}`,
);
writeFileSync(path.join(outDir, "SHA256SUMS.txt"), `${checksumLines.join("\n")}\n`);

console.log(`Built Evalia v${version} release artifacts in ${outDir}:`);
for (const line of checksumLines) {
  console.log(`  ${line}`);
}
