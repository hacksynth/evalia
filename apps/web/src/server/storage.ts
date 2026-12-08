import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const DEFAULT_STORAGE_DIR = path.resolve(process.cwd(), "data", "uploads");

export function getStorageRoot(): string {
  return process.env.EVALIA_STORAGE_DIR
    ? path.resolve(process.env.EVALIA_STORAGE_DIR)
    : DEFAULT_STORAGE_DIR;
}

export function getMaxUploadBytes(): number {
  const mb = Number(process.env.EVALIA_MAX_UPLOAD_MB ?? 50);
  return Math.max(1, mb) * 1024 * 1024;
}

function resolveSafePath(storageKey: string): string {
  const root = getStorageRoot();
  const resolved = path.resolve(root, storageKey);
  if (!resolved.startsWith(root + path.sep) && resolved !== root) {
    throw new Error("Invalid storage path");
  }
  return resolved;
}

export async function saveUploadedFile(params: {
  userId: string;
  subjectId: string;
  originalFilename: string;
  buffer: Buffer;
}): Promise<{ storageKey: string; contentHash: string; byteSize: number }> {
  const maxBytes = getMaxUploadBytes();
  if (params.buffer.byteLength > maxBytes) {
    throw new Error(`File exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))}MB)`);
  }

  const ext = path.extname(params.originalFilename).replace(/[^a-zA-Z0-9.]/g, "").slice(0, 12);
  const safeKey = path.join(
    params.userId.replace(/[^a-zA-Z0-9_-]/g, "_"),
    params.subjectId.replace(/[^a-zA-Z0-9_-]/g, "_"),
    `${randomUUID()}${ext}`,
  );
  const targetPath = resolveSafePath(safeKey);
  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, params.buffer);

  const contentHash = createHash("sha256").update(params.buffer).digest("hex");
  return {
    storageKey: safeKey,
    contentHash,
    byteSize: params.buffer.byteLength,
  };
}

export async function readUploadedFile(storageKey: string): Promise<Buffer> {
  return readFile(resolveSafePath(storageKey));
}

export async function deleteUploadedFile(storageKey: string): Promise<void> {
  try {
    await unlink(resolveSafePath(storageKey));
  } catch {
    // Ignore missing file
  }
}
