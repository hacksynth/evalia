import { buildTutorSystemPrompt, formatSourceChunksForPrompt, generateText } from "@evalia/ai";
import { conceptNodes, db, subjects, tutorMessages, tutorThreads } from "@evalia/db";
import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AiModelNotConfiguredError, getUserChatModel } from "@/server/ai-router";
import { getCurrentUser } from "@/server/auth";
import { chunksToCitations, retrieveSubjectChunks } from "@/server/rag";
import { enforceAiRateLimit } from "@/server/rate-limit";

const postTutorSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  mode: z.enum(["socratic", "feynman", "qa"]).default("socratic"),
  selectedExcerpt: z.string().trim().max(1500).optional(),
});

async function getOwnedNode(nodeId: string, userId: string) {
  const [row] = await db
    .select({ node: conceptNodes, subject: subjects })
    .from(conceptNodes)
    .innerJoin(subjects, eq(conceptNodes.subjectId, subjects.id))
    .where(and(eq(conceptNodes.id, nodeId), eq(subjects.userId, userId)));
  return row ?? null;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ nodeId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { nodeId } = await context.params;

  const owned = await getOwnedNode(nodeId, user.id);
  if (!owned) return NextResponse.json({ error: "Concept node not found" }, { status: 404 });

  const [thread] = await db
    .select()
    .from(tutorThreads)
    .where(and(eq(tutorThreads.conceptNodeId, nodeId), eq(tutorThreads.userId, user.id)));

  if (!thread) {
    return NextResponse.json({ thread: null, messages: [] });
  }

  const messages = await db
    .select()
    .from(tutorMessages)
    .where(eq(tutorMessages.threadId, thread.id))
    .orderBy(asc(tutorMessages.createdAt));

  return NextResponse.json({ thread, messages });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ nodeId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceAiRateLimit(user.id);
  if (limited) return limited;
  const { nodeId } = await context.params;

  const owned = await getOwnedNode(nodeId, user.id);
  if (!owned) return NextResponse.json({ error: "Concept node not found" }, { status: 404 });

  const rawBody = await request.json().catch(() => null);
  const parsed = postTutorSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid message" }, { status: 400 });
  }

  try {
    const { model } = await getUserChatModel(user.id, "fast");

    let [thread] = await db
      .select()
      .from(tutorThreads)
      .where(and(eq(tutorThreads.conceptNodeId, nodeId), eq(tutorThreads.userId, user.id)));

    if (!thread) {
      const [created] = await db
        .insert(tutorThreads)
        .values({
          subjectId: owned.subject.id,
          conceptNodeId: nodeId,
          userId: user.id,
          mode: parsed.data.mode,
          title: owned.node.title,
        })
        .returning();
      thread = created!;
    } else if (thread.mode !== parsed.data.mode) {
      await db
        .update(tutorThreads)
        .set({ mode: parsed.data.mode, updatedAt: new Date() })
        .where(eq(tutorThreads.id, thread.id));
    }

    const [userMsg] = await db
      .insert(tutorMessages)
      .values({
        threadId: thread.id,
        role: "user",
        content: parsed.data.message,
        selectedExcerpt: parsed.data.selectedExcerpt || null,
        citations: [],
      })
      .returning();

    const history = await db
      .select()
      .from(tutorMessages)
      .where(eq(tutorMessages.threadId, thread.id))
      .orderBy(asc(tutorMessages.createdAt));

    const recentHistory = history.slice(-12);

    const chunks = await retrieveSubjectChunks({
      userId: user.id,
      subjectId: owned.subject.id,
      query: `${owned.node.title} ${parsed.data.selectedExcerpt ?? ""} ${parsed.data.message}`,
      limit: 4,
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

    const system = buildTutorSystemPrompt({
      subjectTitle: owned.subject.title,
      nodeTitle: owned.node.title,
      lessonMarkdown: owned.node.lessonMarkdown,
      mode: parsed.data.mode,
      sourceContext,
      locale: owned.subject.language,
    });

    const { text } = await generateText({
      model,
      system,
      messages: recentHistory.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.selectedExcerpt
          ? `[Highlighted Excerpt]: "${m.selectedExcerpt}"\n\n${m.content}`
          : m.content,
      })),
    });

    const [assistantMsg] = await db
      .insert(tutorMessages)
      .values({
        threadId: thread.id,
        role: "assistant",
        content: text.trim(),
        citations: chunksToCitations(chunks),
      })
      .returning();

    return NextResponse.json({
      threadId: thread.id,
      userMessage: userMsg,
      assistantMessage: assistantMsg,
    });
  } catch (err) {
    if (err instanceof AiModelNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 412 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Tutor generation failed" },
      { status: 500 },
    );
  }
}
