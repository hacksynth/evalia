import { type JobStatus, listJobsForUser } from "@evalia/db";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import { describeJobs } from "@/server/jobs/describe";

const STATUSES: JobStatus[] = ["queued", "running", "completed", "failed", "cancelled"];

/** Lists the current user's background jobs, newest first. ?status=queued,running&limit=50&before=ISO */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(request.url);
  const statuses = (url.searchParams.get("status") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is JobStatus => (STATUSES as string[]).includes(s));
  const limit = Number.parseInt(url.searchParams.get("limit") ?? "50", 10);
  const beforeRaw = url.searchParams.get("before");
  const before = beforeRaw ? new Date(beforeRaw) : undefined;

  const rows = await listJobsForUser(user.id, {
    statuses,
    limit: Number.isFinite(limit) ? limit : 50,
    before: before && !Number.isNaN(before.getTime()) ? before : undefined,
  });
  const jobs = await describeJobs(rows, user.id);
  return NextResponse.json({ jobs }, { headers: { "Cache-Control": "no-store" } });
}
