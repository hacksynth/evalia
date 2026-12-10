import { listJobsForUser } from "@evalia/db";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { JobsClient } from "@/components/jobs-client";
import { getCurrentUser } from "@/server/auth";
import { describeJobs, type JobView } from "@/server/jobs/describe";

export const dynamic = "force-dynamic";

export default async function JobsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  let initialJobs: JobView[] = [];
  try {
    initialJobs = await describeJobs(await listJobsForUser(user.id, { limit: 50 }), user.id);
  } catch {
    initialJobs = [];
  }

  return (
    <AppShell user={user}>
      <JobsClient initialJobs={initialJobs} />
    </AppShell>
  );
}
