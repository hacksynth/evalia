import { listJobLogsForUser } from "@evalia/db";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Timeline of one of the current user's jobs, oldest first. */
export async function GET(_request: Request, context: { params: Promise<{ jobId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { jobId } = await context.params;
  if (!UUID_RE.test(jobId)) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const found = await listJobLogsForUser(jobId, user.id);
  if (!found) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  return NextResponse.json(
    {
      logs: found.logs.map((log) => ({
        id: log.id,
        level: log.level,
        message: log.message,
        createdAt: log.createdAt.toISOString(),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
