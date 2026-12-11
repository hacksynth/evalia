import {
  buildLessonPrompt,
  formatSourceChunksForPrompt,
  generateText,
  type LanguageModel,
  streamText,
} from "@evalia/ai";
import { conceptNodes, db, subjects } from "@evalia/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { AiModelNotConfiguredError, getUserChatModel } from "@/server/ai-router";
import { getCurrentUser } from "@/server/auth";
import { recomputeSubjectMastery } from "@/server/mastery-service";
import { chunksToCitations, retrieveSubjectChunks } from "@/server/rag";
import { enforceAiRateLimit } from "@/server/rate-limit";

const NDJSON_CONTENT_TYPE = "application/x-ndjson";

type LessonStreamEvent =
  | { type: "delta"; text: string }
  | { type: "done"; node: typeof conceptNodes.$inferSelect }
  | { type: "error"; error: string };

function wantsStream(request: Request): boolean {
  return (request.headers.get("accept") ?? "").includes(NDJSON_CONTENT_TYPE);
}

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err) return err;
  return fallback;
}

export async function POST(request: Request, context: { params: Promise<{ nodeId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceAiRateLimit(user.id);
  if (limited) return limited;
  const { nodeId } = await context.params;

  const [owned] = await db
    .select({ node: conceptNodes, subject: subjects })
    .from(conceptNodes)
    .innerJoin(subjects, eq(conceptNodes.subjectId, subjects.id))
    .where(and(eq(conceptNodes.id, nodeId), eq(subjects.userId, user.id)));

  if (!owned) {
    return NextResponse.json({ error: "Concept node not found" }, { status: 404 });
  }

  let model: LanguageModel;
  try {
    ({ model } = await getUserChatModel(user.id, "reasoning"));
  } catch (err) {
    if (err instanceof AiModelNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 412 });
    }
    return NextResponse.json(
      { error: errorMessage(err, "Failed to generate lesson") },
      { status: 500 },
    );
  }

  let prepared: Awaited<ReturnType<typeof prepareLesson>>;
  try {
    prepared = await prepareLesson(user.id, owned);
  } catch (err) {
    return NextResponse.json(
      { error: errorMessage(err, "Failed to generate lesson") },
      { status: 500 },
    );
  }

  const saveLesson = async (text: string) => {
    const [updated] = await db
      .update(conceptNodes)
      .set({
        lessonMarkdown: text.trim(),
        lessonStatus: "ready",
        sourceCitations: prepared.citations,
        updatedAt: new Date(),
      })
      .where(eq(conceptNodes.id, nodeId))
      .returning();
    await recomputeSubjectMastery(owned.subject.id, user.id);
    return updated;
  };

  if (!wantsStream(request)) {
    try {
      const { text } = await generateText({
        model,
        system: prepared.system,
        prompt: prepared.prompt,
      });
      return NextResponse.json({ node: await saveLesson(text) });
    } catch (err) {
      return NextResponse.json(
        { error: errorMessage(err, "Failed to generate lesson") },
        { status: 500 },
      );
    }
  }

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: LessonStreamEvent) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        const result = streamText({
          model,
          system: prepared.system,
          prompt: prepared.prompt,
          abortSignal: request.signal,
        });
        let text = "";
        let streamError: unknown = null;
        for await (const part of result.fullStream) {
          if (part.type === "text-delta") {
            text += part.text;
            send({ type: "delta", text: part.text });
          } else if (part.type === "error") {
            streamError = part.error;
            break;
          }
        }
        if (streamError) {
          send({ type: "error", error: errorMessage(streamError, "Failed to generate lesson") });
        } else if (!text.trim()) {
          send({ type: "error", error: "The model returned an empty lesson" });
        } else {
          const node = await saveLesson(text);
          if (node) send({ type: "done", node });
          else send({ type: "error", error: "Concept node not found" });
        }
      } catch (err) {
        send({ type: "error", error: errorMessage(err, "Failed to generate lesson") });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": `${NDJSON_CONTENT_TYPE}; charset=utf-8`,
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}

async function prepareLesson(
  userId: string,
  owned: { node: typeof conceptNodes.$inferSelect; subject: typeof subjects.$inferSelect },
) {
  const chunks = await retrieveSubjectChunks({
    userId,
    subjectId: owned.subject.id,
    query: `${owned.node.title} ${owned.node.summary ?? ""} ${owned.node.learningObjectives.join(" ")}`,
    limit: 6,
  });

  const sourceContext = formatSourceChunksForPrompt(
    chunks.map((c, idx) => ({
      index: idx + 1,
      sourceTitle: c.sourceTitle,
      pageNumber: c.metadata.pageNumber,
      headingPath: c.metadata.headingPath,
      content: c.content,
    })),
  );

  const { system, prompt } = buildLessonPrompt({
    subjectTitle: owned.subject.title,
    nodeTitle: owned.node.title,
    nodeSummary: owned.node.summary,
    objectives: owned.node.learningObjectives,
    sourceContext,
    locale: owned.subject.language,
  });

  return { system, prompt, citations: chunksToCitations(chunks) };
}
