import { redirect } from "next/navigation";
import { ExamRoom } from "@/components/exam-room";
import { getCurrentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function ExamRoomPage({
  params,
}: {
  params: Promise<{ examId: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { examId } = await params;

  return <ExamRoom examId={examId} />;
}
