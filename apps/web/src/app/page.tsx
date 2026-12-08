import { aiProviderConfigs, db, practiceItems, subjects } from "@evalia/db";
import { and, count, eq, lte } from "drizzle-orm";
import { ArrowRight, BookOpen, CalendarClock, Sparkles } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AppShell } from "@/components/app-shell";
import { getCurrentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function TodayPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const t = await getTranslations("today");
  const tCommon = await getTranslations("common");

  let providerCount = 0;
  let subjectCount = 0;
  let dueReviewCount = 0;

  try {
    const [pCount] = await db
      .select({ value: count() })
      .from(aiProviderConfigs)
      .where(eq(aiProviderConfigs.userId, user.id));
    providerCount = Number(pCount?.value ?? 0);

    const [sCount] = await db
      .select({ value: count() })
      .from(subjects)
      .where(eq(subjects.userId, user.id));
    subjectCount = Number(sCount?.value ?? 0);

    const [dCount] = await db
      .select({ value: count() })
      .from(practiceItems)
      .where(
        and(
          eq(practiceItems.userId, user.id),
          eq(practiceItems.isSuspended, false),
          lte(practiceItems.dueAt, new Date()),
        ),
      );
    dueReviewCount = Number(dCount?.value ?? 0);
  } catch {
    // Database might not be pushed yet during first boot
  }

  const statuses = ["unstarted", "learning", "practicing", "mastered", "at_risk"] as const;

  return (
    <AppShell user={user}>
      <div className="flex flex-col gap-6">
        {user.isLocalSingleUser && (
          <div className="rounded-[6px] border border-[var(--color-warning)] bg-[var(--color-warning-soft)] px-4 py-3 text-[13px] text-[var(--color-warning-deep)]">
            {tCommon("localModeWarning")}
          </div>
        )}

        <div>
          <div className="type-mono-eyebrow mb-1">WORKSPACE / OVERVIEW</div>
          <h1 className="type-heading-lg m-0">{t("title")}</h1>
          <p className="mt-1.5 text-[14px] text-[var(--color-body)]">{t("subtitle")}</p>
        </div>

        {providerCount === 0 && (
          <div className="feature-card flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div className="flex items-start gap-3">
              <Sparkles size={16} className="mt-1 shrink-0 text-[var(--color-ink)]" />
              <div>
                <div className="text-[14px] font-medium text-[var(--color-ink)]">
                  {t("configureAiBannerTitle")}
                </div>
                <p className="mt-1 mb-0 text-[13px] text-[var(--color-body)]">
                  {t("configureAiBannerDesc")}
                </p>
              </div>
            </div>
            <Link href="/settings" className="btn btn-primary btn-sm shrink-0 no-underline">
              <span>{t("configureAiAction")}</span>
              <ArrowRight size={14} />
            </Link>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="feature-card flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="type-mono-eyebrow mb-1">SPACED PRACTICE</div>
                <div className="flex items-center gap-2 text-[16px] font-semibold tracking-tight text-[var(--color-ink)]">
                  <CalendarClock size={16} />
                  <span>{t("dueReviewsTitle")}</span>
                </div>
              </div>
              <span className="tabular-nums font-mono text-[28px] font-semibold leading-none text-[var(--color-ink)]">
                {dueReviewCount}
              </span>
            </div>
            <p className="m-0 text-[13px] leading-relaxed text-[var(--color-body)]">
              {t("dueReviewsEmpty")}
            </p>
          </div>

          <div className="feature-card flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="type-mono-eyebrow mb-1">KNOWLEDGE TREE</div>
                <div className="flex items-center gap-2 text-[16px] font-semibold tracking-tight text-[var(--color-ink)]">
                  <BookOpen size={16} />
                  <span>{t("subjectsTitle")}</span>
                </div>
              </div>
              <span className="tabular-nums font-mono text-[28px] font-semibold leading-none text-[var(--color-ink)]">
                {subjectCount}
              </span>
            </div>
            <p className="m-0 text-[13px] leading-relaxed text-[var(--color-body)]">
              {t("subjectsEmptyDesc")}
            </p>
          </div>
        </div>

        <section className="feature-card flex flex-col gap-3">
          <div className="type-mono-eyebrow">{t("masteryOverviewTitle")}</div>
          <div className="flex flex-wrap items-center gap-2">
            {statuses.map((status) => (
              <span key={status} className="badge-mastery" data-status={status}>
                <span className="mastery-dot" data-status={status} />
                <span>{t(`status.${status}`)}</span>
              </span>
            ))}
          </div>
          <p className="m-0 text-[13px] text-[var(--color-body)]">{t("phase1Ready")}</p>
        </section>
      </div>
    </AppShell>
  );
}
