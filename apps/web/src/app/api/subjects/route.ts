import { conceptNodes, db, practiceItems, sources, subjects } from "@evalia/db";
import { and, desc, eq, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";

const createSubjectSchema = z.object({
  title: z.string().trim().min(1).max(140),
  description: z.string().trim().max(1000).optional(),
  goalPrompt: z.string().trim().max(2000).optional(),
  language: z.enum(["en", "zh-CN"]).default("zh-CN"),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const subjectRows = await db
    .select()
    .from(subjects)
    .where(eq(subjects.userId, user.id))
    .orderBy(desc(subjects.updatedAt));

  const enriched = await Promise.all(
    subjectRows.map(async (subject) => {
      const [nodes, sourceList, dueItems] = await Promise.all([
        db
          .select({
            id: conceptNodes.id,
            parentId: conceptNodes.parentId,
            masteryScore: conceptNodes.masteryScore,
            masteryStatus: conceptNodes.masteryStatus,
          })
          .from(conceptNodes)
          .where(eq(conceptNodes.subjectId, subject.id)),
        db
          .select({ id: sources.id })
          .from(sources)
          .where(eq(sources.subjectId, subject.id)),
        db
          .select({ id: practiceItems.id })
          .from(practiceItems)
          .where(
            and(
              eq(practiceItems.subjectId, subject.id),
              eq(practiceItems.userId, user.id),
              eq(practiceItems.isSuspended, false),
              lte(practiceItems.dueAt, new Date()),
            ),
          ),
      ]);

      const rootNodes = nodes.filter((n) => n.parentId === null);
      const avgMastery =
        rootNodes.length > 0
          ? Math.round(
              (rootNodes.reduce((sum, n) => sum + n.masteryScore, 0) / rootNodes.length) * 10,
            ) / 10
          : 0;

      return {
        ...subject,
        nodeCount: nodes.length,
        sourceCount: sourceList.length,
        dueCount: dueItems.length,
        atRiskCount: nodes.filter((n) => n.masteryStatus === "at_risk").length,
        averageMastery: avgMastery,
      };
    }),
  );

  return NextResponse.json({ subjects: enriched });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const parsed = createSubjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid subject data", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const [created] = await db
    .insert(subjects)
    .values({
      userId: user.id,
      title: parsed.data.title,
      description: parsed.data.description || null,
      goalPrompt: parsed.data.goalPrompt || null,
      language: parsed.data.language,
    })
    .returning();

  return NextResponse.json({ subject: created }, { status: 201 });
}
