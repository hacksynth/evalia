import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AppShell } from "@/components/app-shell";
import { getCurrentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function ExamsPlaceholderPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const tNav = await getTranslations("nav");
  const tToday = await getTranslations("today");

  return (
    <AppShell user={user}>
      <div className="feature-card">
        <div className="type-mono-eyebrow mb-1">EXAMS & RUBRIC GRADING</div>
        <h1 className="type-heading-md m-0">{tNav("exams")}</h1>
        <p className="mt-2 mb-0 text-[14px] text-[var(--color-body)]">
          {tToday("phase1Ready")}
        </p>
      </div>
    </AppShell>
  );
}
