import { createHash, createHmac } from "node:crypto";
import { access, constants, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

export type StorageDriverType = "local" | "s3";

export interface StorageHealthResult {
  ok: boolean;
  driver: StorageDriverType;
  message: string;
  latencyMs: number;
}

export interface StorageAdapter {
  readonly driver: StorageDriverType;
  putObject(key: string, body: Buffer, contentType?: string): Promise<void>;
  getObject(key: string): Promise<Buffer>;
  deleteObject(key: string): Promise<void>;
  checkHealth(): Promise<StorageHealthResult>;
}

export interface LocalStorageConfig {
  rootDir: string;
}

export class LocalStorageAdapter implements StorageAdapter {
  readonly driver: StorageDriverType = "local";
  private readonly rootDir: string;

  constructor(config: LocalStorageConfig) {
    this.rootDir = path.resolve(config.rootDir);
  }

  resolveSafePath(storageKey: string): string {
    const normalizedKey = storageKey.replace(/^\/+/, "");
    const resolved = path.resolve(this.rootDir, normalizedKey);
    if (!resolved.startsWith(this.rootDir + path.sep) && resolved !== this.rootDir) {
      throw new Error("Invalid storage path: path traversal detected");
    }
    return resolved;
  }

  async putObject(key: string, body: Buffer, _contentType?: string): Promise<void> {
    const targetPath = this.resolveSafePath(key);
    await mkdir(path.dirname(targetPath), { recursive: true });
    await writeFile(targetPath, body);
  }

  async getObject(key: string): Promise<Buffer> {
    return readFile(this.resolveSafePath(key));
  }

  async deleteObject(key: string): Promise<void> {
    try {
      await unlink(this.resolveSafePath(key));
    } catch {
      // Ignore missing files
    }
  }

  async checkHealth(): Promise<StorageHealthResult> {
    const start = Date.now();
    try {
      await mkdir(this.rootDir, { recursive: true });
      await access(this.rootDir, constants.R_OK | constants.W_OK);
      return {
        ok: true,
        driver: "local",
        message: `Writable local directory: ${this.rootDir}`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        driver: "local",
        message: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - start,
      };
    }
  }
}

// =============================================================================
// S3 / Cloudflare R2 / MinIO Object Storage Adapter (Zero-Dependency SigV4)
// =============================================================================

export interface S3StorageConfig {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  endpoint?: string | null;
  forcePathStyle?: boolean;
  keyPrefix?: string | null;
  sessionToken?: string | null;
}

function sha256Hex(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function encodeRfc3986(segment: string): string {
  return encodeURIComponent(segment).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodeCanonicalPath(pathname: string): string {
  return pathname
    .split("/")
    .map((part) => encodeRfc3986(part))
    .join("/");
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export interface SignedS3Request {
  url: string;
  headers: Record<string, string>;
  canonicalRequest: string;
  stringToSign: string;
}

export function signAwsV4Request(params: {
  method: "GET" | "PUT" | "DELETE" | "HEAD";
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string | null;
  payload?: Buffer | string;
  contentType?: string;
  now?: Date;
}): SignedS3Request {
  const now = params.now ?? new Date();
  const { amzDate, dateStamp } = formatAmzDate(now);
  const payloadHash = sha256Hex(params.payload ?? "");

  const headersMap = new Map<string, string>();
  headersMap.set("host", params.url.host);
  headersMap.set("x-amz-content-sha256", payloadHash);
  headersMap.set("x-amz-date", amzDate);
  if (params.contentType) {
    headersMap.set("content-type", params.contentType);
  }
  if (params.sessionToken) {
    headersMap.set("x-amz-security-token", params.sessionToken);
  }

  const sortedKeys = [...headersMap.keys()].sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headersMap.get(k)!.trim()}\n`).join("");
  const signedHeaders = sortedKeys.join(";");

  const canonicalQuery = [...params.url.searchParams.entries()]
    .sort(([aKey, aVal], [bKey, bVal]) =>
      aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey),
    )
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join("&");

  const canonicalUri = encodeCanonicalPath(params.url.pathname || "/");
  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const outHeaders: Record<string, string> = {};
  for (const [k, v] of headersMap.entries()) {
    if (k !== "host") {
      outHeaders[k] = v;
    }
  }
  outHeaders.authorization = authorization;

  return {
    url: params.url.toString(),
    headers: outHeaders,
    canonicalRequest,
    stringToSign,
  };
}

export class S3StorageAdapter implements StorageAdapter {
  readonly driver: StorageDriverType = "s3";
  private readonly config: Required<
    Pick<S3StorageConfig, "bucket" | "region" | "accessKeyId" | "secretAccessKey" | "forcePathStyle">
  > & {
    endpoint: string | null;
    keyPrefix: string;
    sessionToken: string | null;
  };

  constructor(config: S3StorageConfig) {
    if (!config.bucket?.trim()) {
      throw new Error("S3StorageAdapter requires a bucket name");
    }
    if (!config.accessKeyId?.trim() || !config.secretAccessKey?.trim()) {
      throw new Error("S3StorageAdapter requires accessKeyId and secretAccessKey");
    }
    const cleanEndpoint = config.endpoint?.trim().replace(/\/+$/, "") || null;
    const cleanPrefix = (config.keyPrefix ?? "")
      .trim()
      .replace(/^\/+/, "")
      .replace(/\/+$/, "");

    this.config = {
      bucket: config.bucket.trim(),
      region: config.region?.trim() || "us-east-1",
      accessKeyId: config.accessKeyId.trim(),
      secretAccessKey: config.secretAccessKey.trim(),
      endpoint: cleanEndpoint,
      forcePathStyle: config.forcePathStyle ?? Boolean(cleanEndpoint),
      keyPrefix: cleanPrefix,
      sessionToken: config.sessionToken?.trim() || null,
    };
  }

  private normalizeObjectKey(key: string): string {
    const clean = key.replace(/\\/g, "/").replace(/^\/+/, "");
    if (clean.split("/").includes("..")) {
      throw new Error("Invalid object key: parent directory segments are not allowed");
    }
    return this.config.keyPrefix ? `${this.config.keyPrefix}/${clean}` : clean;
  }

  buildUrl(objectKey?: string): URL {
    const encodedKey = objectKey
      ? objectKey
          .split("/")
          .map((seg) => encodeRfc3986(seg))
          .join("/")
      : "";

    if (this.config.endpoint) {
      const base = new URL(this.config.endpoint);
      if (this.config.forcePathStyle) {
        const basePath = base.pathname.replace(/\/+$/, "");
        base.pathname = encodedKey
          ? `${basePath}/${encodeRfc3986(this.config.bucket)}/${encodedKey}`
          : `${basePath}/${encodeRfc3986(this.config.bucket)}`;
        return base;
      }
      base.hostname = `${this.config.bucket}.${base.hostname}`;
      base.pathname = encodedKey ? `/${encodedKey}` : "/";
      return base;
    }

    if (this.config.forcePathStyle) {
      return new URL(
        encodedKey
          ? `https://s3.${this.config.region}.amazonaws.com/${encodeRfc3986(this.config.bucket)}/${encodedKey}`
          : `https://s3.${this.config.region}.amazonaws.com/${encodeRfc3986(this.config.bucket)}`,
      );
    }

    return new URL(
      encodedKey
        ? `https://${this.config.bucket}.s3.${this.config.region}.amazonaws.com/${encodedKey}`
        : `https://${this.config.bucket}.s3.${this.config.region}.amazonaws.com/`,
    );
  }

  async putObject(key: string, body: Buffer, contentType?: string): Promise<void> {
    const objectKey = this.normalizeObjectKey(key);
    const url = this.buildUrl(objectKey);
    const signed = signAwsV4Request({
      method: "PUT",
      url,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      sessionToken: this.config.sessionToken,
      payload: body,
      contentType: contentType || "application/octet-stream",
    });

    const response = await fetch(signed.url, {
      method: "PUT",
      headers: signed.headers,
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        `S3 PUT failed (${response.status}): ${detail.slice(0, 300) || response.statusText}`,
      );
    }
  }

  async getObject(key: string): Promise<Buffer> {
    const objectKey = this.normalizeObjectKey(key);
    const url = this.buildUrl(objectKey);
    const signed = signAwsV4Request({
      method: "GET",
      url,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      sessionToken: this.config.sessionToken,
    });

    const response = await fetch(signed.url, {
      method: "GET",
      headers: signed.headers,
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
      throw new Error(`S3 GET failed (${response.status}): ${response.statusText}`);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  async deleteObject(key: string): Promise<void> {
    const objectKey = this.normalizeObjectKey(key);
    const url = this.buildUrl(objectKey);
    const signed = signAwsV4Request({
      method: "DELETE",
      url,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      sessionToken: this.config.sessionToken,
    });

    const response = await fetch(signed.url, {
      method: "DELETE",
      headers: signed.headers,
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok && response.status !== 404) {
      throw new Error(`S3 DELETE failed (${response.status}): ${response.statusText}`);
    }
  }

  async checkHealth(): Promise<StorageHealthResult> {
    const start = Date.now();
    try {
      const url = this.buildUrl();
      const signed = signAwsV4Request({
        method: "HEAD",
        url,
        region: this.config.region,
        accessKeyId: this.config.accessKeyId,
        secretAccessKey: this.config.secretAccessKey,
        sessionToken: this.config.sessionToken,
      });

      const response = await fetch(signed.url, {
        method: "HEAD",
        headers: signed.headers,
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {
        return {
          ok: false,
          driver: "s3",
          message: `Bucket HEAD returned HTTP ${response.status}`,
          latencyMs: Date.now() - start,
        };
      }

      return {
        ok: true,
        driver: "s3",
        message: `Connected to bucket "${this.config.bucket}" (${this.config.endpoint ?? `AWS S3 ${this.config.region}`})`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        driver: "s3",
        message: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - start,
      };
    }
  }
}
