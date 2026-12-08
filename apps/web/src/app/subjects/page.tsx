import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AppShell } from "@/components/app-shell";
import { getCurrentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function SubjectsPlaceholderPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const t = await getTranslations("today");

  return (
    <AppShell user={user}>
      <div className="feature-card">
        <div className="type-mono-eyebrow mb-1">KNOWLEDGE TREE</div>
        <h1 className="type-heading-md m-0">{t("subjectsTitle")}</h1>
        <p className="mt-2 mb-0 text-[14px] text-[var(--color-body)]">
          {t("subjectsEmptyDesc")}
        </p>
      </div>
    </AppShell>
  );
}
