import { db, enqueueJob, sources, subjects } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import type { PdfParserMode } from "@/server/parser-config";
import { enforceAiRateLimit } from "@/server/rate-limit";
import { ingestSource, markSourceFailed } from "@/server/source-ingest";
import { deleteUploadedFile, saveUploadedFile } from "@/server/storage";

/**
 * Clients opt into background parsing with `Prefer: respond-async` (RFC 7240) or `?async=1`.
 * Without it the request parses inline as before, so already-shipped 0.4.x clients keep working.
 */
function wantsAsync(request: Request): boolean {
  const prefer = request.headers.get("prefer")?.toLowerCase() ?? "";
  if (prefer.split(/[,;]/).some((token) => token.trim() === "respond-async")) return true;
  const flag = new URL(request.url).searchParams.get("async");
  return flag === "1" || flag === "true";
}

function inferSourceType(
  filename: string,
  mimeType: string,
): "pdf" | "markdown" | "txt" | "image" {
  const lowerName = filename.toLowerCase();
  if (mimeType === "application/pdf" || lowerName.endsWith(".pdf")) return "pdf";
  if (
    mimeType.startsWith("image/") ||
    lowerName.endsWith(".png") ||
    lowerName.endsWith(".jpg") ||
    lowerName.endsWith(".jpeg") ||
    lowerName.endsWith(".webp")
  ) {
    return "image";
  }
  if (
    mimeType.includes("markdown") ||
    lowerName.endsWith(".md") ||
    lowerName.endsWith(".mdx")
  ) {
    return "markdown";
  }
  return "txt";
}

function parseRequestedParserMode(raw: unknown): PdfParserMode | undefined {
  if (
    raw === "auto" ||
    raw === "builtin-pdf" ||
    raw === "vision-pdf" ||
    raw === "external-http"
  ) {
    return raw;
  }
  return undefined;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceAiRateLimit(user.id);
  if (limited) return limited;
  const { id: subjectId } = await context.params;

  const [subject] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, subjectId), eq(subjects.userId, user.id)));

  if (!subject) {
    return NextResponse.json({ error: "Subject not found" }, { status: 404 });
  }

  const contentType = request.headers.get("content-type") ?? "";
  const asyncMode = wantsAsync(request);
  let sourceRecordId: string | null = null;

  try {
    let sourceType: "pdf" | "markdown" | "txt" | "url" | "image";
    let title: string;
    let originalFilename: string | null = null;
    let sourceUrl: string | null = null;
    let mimeType: string | null = null;
    let buffer: Buffer | undefined;
    let storageKey: string | null = null;
    let contentHash: string | null = null;
    let byteSize: number | null = null;
    let requestedParserMode: PdfParserMode | undefined;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Missing uploaded file" }, { status: 400 });
      }
      originalFilename = file.name || "untitled.txt";
      mimeType = file.type || "text/plain";
      sourceType = inferSourceType(originalFilename, mimeType);
      requestedParserMode = parseRequestedParserMode(formData.get("parserMode"));
      title =
        (typeof formData.get("title") === "string" && String(formData.get("title")).trim()) ||
        originalFilename.replace(/\.[^.]+$/, "");
      buffer = Buffer.from(await file.arrayBuffer());

      const stored = await saveUploadedFile({
        userId: user.id,
        subjectId,
        originalFilename,
        buffer,
        contentType: mimeType,
      });
      storageKey = stored.storageKey;
      contentHash = stored.contentHash;
      byteSize = stored.byteSize;
    } else {
      const body = (await request.json().catch(() => null)) as {
        url?: string;
        title?: string;
        text?: string;
      } | null;

      if (body?.url?.trim()) {
        sourceType = "url";
        sourceUrl = body.url.trim();
        title = body.title?.trim() || sourceUrl;
        mimeType = "text/html";
      } else if (body?.text?.trim()) {
        sourceType = "markdown";
        title = body.title?.trim() || "Pasted Notes";
        mimeType = "text/markdown";
        buffer = Buffer.from(body.text, "utf8");
        byteSize = buffer.byteLength;
      } else {
        return NextResponse.json(
          { error: "Provide a file upload, a url, or markdown text" },
          { status: 400 },
        );
      }
    }

    const [created] = await db
      .insert(sources)
      .values({
        subjectId,
        userId: user.id,
        sourceType,
        title,
        originalFilename,
        sourceUrl,
        storageKey,
        mimeType,
        byteSize,
        contentHash,
        parserId: requestedParserMode ?? "auto",
        parseStatus: asyncMode ? "pending" : "processing",
      })
      .returning();

    sourceRecordId = created!.id;

    if (asyncMode) {
      const job = await enqueueJob({
        userId: user.id,
        jobType: "parse_source",
        payload: {
          sourceId: created!.id,
          ...(requestedParserMode ? { parserMode: requestedParserMode } : {}),
          // Pasted notes are not written to storage, so the job carries the text itself.
          ...(!storageKey && buffer ? { text: buffer.toString("utf8") } : {}),
        },
      });
      return NextResponse.json(
        { source: created, job: { id: job!.id, status: job!.status } },
        { status: 202, headers: { Location: `/api/jobs/${job!.id}` } },
      );
    }

    const result = await ingestSource({
      sourceId: created!.id,
      userId: user.id,
      buffer,
      requestedParserMode,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (sourceRecordId) {
      await markSourceFailed(sourceRecordId, message);
    }
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id: subjectId } = await context.params;
  const sourceId = new URL(request.url).searchParams.get("sourceId");

  if (!sourceId) {
    return NextResponse.json({ error: "Missing sourceId" }, { status: 400 });
  }

  const [existing] = await db
    .select()
    .from(sources)
    .where(
      and(
        eq(sources.id, sourceId),
        eq(sources.subjectId, subjectId),
        eq(sources.userId, user.id),
      ),
    );

  if (!existing) {
    return NextResponse.json({ error: "Source not found" }, { status: 404 });
  }

  if (existing.storageKey) {
    await deleteUploadedFile(existing.storageKey);
  }

  await db.delete(sources).where(eq(sources.id, sourceId));
  return NextResponse.json({ ok: true });
}
