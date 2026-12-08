import { redirect } from "next/navigation";
import { PracticeRunner } from "@/components/practice-runner";
import { getCurrentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function PracticePage({
  searchParams,
}: {
  searchParams: Promise<{
    subjectId?: string;
    conceptNodeId?: string;
    includeUpcoming?: string;
  }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { subjectId, conceptNodeId, includeUpcoming } = await searchParams;

  return (
    <PracticeRunner
      initialSubjectId={subjectId}
      initialConceptNodeId={conceptNodeId}
      initialIncludeUpcoming={includeUpcoming === "true"}
    />
  );
}
