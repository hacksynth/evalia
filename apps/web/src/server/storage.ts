import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import {
  LocalStorageAdapter,
  S3StorageAdapter,
  type StorageAdapter,
  type StorageDriverType,
  type StorageHealthResult,
} from "@evalia/core";

const DEFAULT_STORAGE_DIR = path.resolve(process.cwd(), "data", "uploads");

export interface StorageRuntimeInfo {
  driver: StorageDriverType;
  configured: boolean;
  location: string;
  bucket?: string;
  region?: string;
  endpoint?: string | null;
}

export function getStorageRoot(): string {
  return process.env.EVALIA_STORAGE_DIR
    ? path.resolve(process.env.EVALIA_STORAGE_DIR)
    : DEFAULT_STORAGE_DIR;
}

export function getMaxUploadBytes(): number {
  const mb = Number(process.env.EVALIA_MAX_UPLOAD_MB ?? 50);
  return Math.max(1, mb) * 1024 * 1024;
}

export function getStorageDriverType(): StorageDriverType {
  const driver = (process.env.EVALIA_STORAGE_DRIVER ?? "local").trim().toLowerCase();
  return driver === "s3" ? "s3" : "local";
}

export function getStorageRuntimeInfo(): StorageRuntimeInfo {
  const driver = getStorageDriverType();
  if (driver === "s3") {
    const bucket = process.env.EVALIA_S3_BUCKET?.trim() || "";
    const region = process.env.EVALIA_S3_REGION?.trim() || "auto";
    const endpoint = process.env.EVALIA_S3_ENDPOINT?.trim() || null;
    const hasCreds = Boolean(
      bucket &&
        process.env.EVALIA_S3_ACCESS_KEY_ID?.trim() &&
        process.env.EVALIA_S3_SECRET_ACCESS_KEY?.trim(),
    );
    return {
      driver: "s3",
      configured: hasCreds,
      location: endpoint ? `${endpoint}/${bucket}` : `s3://${bucket} (${region})`,
      bucket,
      region,
      endpoint,
    };
  }

  return {
    driver: "local",
    configured: true,
    location: getStorageRoot(),
  };
}

let cachedAdapter: StorageAdapter | null = null;
let cachedSignature = "";

export function getStorageAdapter(): StorageAdapter {
  const driver = getStorageDriverType();
  const signature = [
    driver,
    process.env.EVALIA_STORAGE_DIR ?? "",
    process.env.EVALIA_S3_BUCKET ?? "",
    process.env.EVALIA_S3_REGION ?? "",
    process.env.EVALIA_S3_ENDPOINT ?? "",
    process.env.EVALIA_S3_FORCE_PATH_STYLE ?? "",
    process.env.EVALIA_S3_PREFIX ?? "",
    process.env.EVALIA_S3_ACCESS_KEY_ID ?? "",
  ].join("|");

  if (cachedAdapter && cachedSignature === signature) {
    return cachedAdapter;
  }

  if (driver === "s3") {
    const bucket = process.env.EVALIA_S3_BUCKET?.trim();
    const accessKeyId = process.env.EVALIA_S3_ACCESS_KEY_ID?.trim();
    const secretAccessKey = process.env.EVALIA_S3_SECRET_ACCESS_KEY?.trim();
    if (!bucket || !accessKeyId || !secretAccessKey) {
      throw new Error(
        "EVALIA_STORAGE_DRIVER=s3 requires EVALIA_S3_BUCKET, EVALIA_S3_ACCESS_KEY_ID, and EVALIA_S3_SECRET_ACCESS_KEY",
      );
    }

    const endpoint = process.env.EVALIA_S3_ENDPOINT?.trim() || null;
    const forcePathStyleEnv = process.env.EVALIA_S3_FORCE_PATH_STYLE?.trim().toLowerCase();
    const forcePathStyle =
      forcePathStyleEnv === "true"
        ? true
        : forcePathStyleEnv === "false"
          ? false
          : Boolean(endpoint);

    cachedAdapter = new S3StorageAdapter({
      bucket,
      region: process.env.EVALIA_S3_REGION?.trim() || "auto",
      endpoint,
      accessKeyId,
      secretAccessKey,
      forcePathStyle,
      keyPrefix: process.env.EVALIA_S3_PREFIX?.trim() || null,
      sessionToken: process.env.EVALIA_S3_SESSION_TOKEN?.trim() || null,
    });
  } else {
    cachedAdapter = new LocalStorageAdapter({
      rootDir: getStorageRoot(),
    });
  }

  cachedSignature = signature;
  return cachedAdapter;
}

export async function saveUploadedFile(params: {
  userId: string;
  subjectId: string;
  originalFilename: string;
  buffer: Buffer;
  contentType?: string;
}): Promise<{ storageKey: string; contentHash: string; byteSize: number }> {
  const maxBytes = getMaxUploadBytes();
  if (params.buffer.byteLength > maxBytes) {
    throw new Error(`File exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))}MB)`);
  }

  const ext = path.extname(params.originalFilename).replace(/[^a-zA-Z0-9.]/g, "").slice(0, 12);
  const safeKey = [
    params.userId.replace(/[^a-zA-Z0-9_-]/g, "_"),
    params.subjectId.replace(/[^a-zA-Z0-9_-]/g, "_"),
    `${randomUUID()}${ext}`,
  ].join("/");

  const adapter = getStorageAdapter();
  await adapter.putObject(safeKey, params.buffer, params.contentType);

  const contentHash = createHash("sha256").update(params.buffer).digest("hex");
  return {
    storageKey: safeKey,
    contentHash,
    byteSize: params.buffer.byteLength,
  };
}

export async function readUploadedFile(storageKey: string): Promise<Buffer> {
  const adapter = getStorageAdapter();
  return adapter.getObject(storageKey);
}

export async function deleteUploadedFile(storageKey: string): Promise<void> {
  try {
    const adapter = getStorageAdapter();
    await adapter.deleteObject(storageKey);
  } catch {
    // Ignore missing object
  }
}

export async function testStorageConnection(): Promise<StorageHealthResult> {
  try {
    const adapter = getStorageAdapter();
    return await adapter.checkHealth();
  } catch (err) {
    return {
      ok: false,
      driver: getStorageDriverType(),
      message: err instanceof Error ? err.message : String(err),
      latencyMs: 0,
    };
  }
}
