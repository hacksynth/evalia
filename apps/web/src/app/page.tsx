import { aiProviderConfigs, conceptNodes, db, practiceItems, subjects } from "@evalia/db";
import { and, count, desc, eq, lte } from "drizzle-orm";
import { AlertTriangle, ArrowRight, BarChart3, BookOpen, CalendarClock, Sparkles } from "lucide-react";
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
  let dueReviewCount = 0;
  let subjectRows: Array<{ id: string; title: string; description: string | null }> = [];
  let atRiskNodes: Array<{
    id: string;
    title: string;
    subjectId: string;
    subjectTitle: string;
    masteryScore: number;
  }> = [];

  try {
    const [pCount] = await db
      .select({ value: count() })
      .from(aiProviderConfigs)
      .where(eq(aiProviderConfigs.userId, user.id));
    providerCount = Number(pCount?.value ?? 0);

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

    subjectRows = await db
      .select({
        id: subjects.id,
        title: subjects.title,
        description: subjects.description,
      })
      .from(subjects)
      .where(eq(subjects.userId, user.id))
      .orderBy(desc(subjects.updatedAt))
      .limit(6);

    atRiskNodes = await db
      .select({
        id: conceptNodes.id,
        title: conceptNodes.title,
        subjectId: conceptNodes.subjectId,
        subjectTitle: subjects.title,
        masteryScore: conceptNodes.masteryScore,
      })
      .from(conceptNodes)
      .innerJoin(subjects, eq(conceptNodes.subjectId, subjects.id))
      .where(and(eq(subjects.userId, user.id), eq(conceptNodes.masteryStatus, "at_risk")))
      .limit(6);
  } catch {
    // Graceful degradation before DB migration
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
            <div className="flex items-center justify-between gap-3">
              <p className="m-0 text-[13px] leading-relaxed text-[var(--color-body)]">
                {t("dueReviewsEmpty")}
              </p>
              <Link href="/practice" className="btn btn-primary btn-sm shrink-0 no-underline">
                <span>{t("startPractice")}</span>
                <ArrowRight size={13} />
              </Link>
            </div>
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
                {subjectRows.length}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <p className="m-0 text-[13px] leading-relaxed text-[var(--color-body)]">
                {t("subjectsEmptyDesc")}
              </p>
              <Link href="/subjects" className="btn btn-secondary btn-sm shrink-0 no-underline">
                <span>{t("subjectsTitle")}</span>
                <ArrowRight size={13} />
              </Link>
            </div>
          </div>
        </div>

        {atRiskNodes.length > 0 && (
          <section className="feature-card flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle size={14} className="text-[var(--status-at-risk)]" />
              <span className="type-mono-eyebrow">{t("atRiskTitle")}</span>
            </div>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {atRiskNodes.map((node) => (
                <Link
                  key={node.id}
                  href={`/subjects/${node.subjectId}?nodeId=${node.id}`}
                  className="flex items-center justify-between rounded-[6px] border border-[var(--color-hairline)] px-3 py-2 text-[13px] text-[var(--color-ink)] no-underline hover:bg-[var(--color-hairline-soft)]"
                >
                  <span className="truncate">
                    {node.subjectTitle} / <strong>{node.title}</strong>
                  </span>
                  <span className="badge-mastery" data-status="at_risk">
                    {Math.round(node.masteryScore)}%
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {subjectRows.length > 0 && (
          <section className="feature-card flex flex-col gap-3">
            <div className="type-mono-eyebrow">{t("subjectsTitle")}</div>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
              {subjectRows.map((s) => (
                <Link
                  key={s.id}
                  href={`/subjects/${s.id}`}
                  className="rounded-[8px] border border-[var(--color-hairline)] p-3.5 text-[var(--color-ink)] no-underline hover:border-[var(--color-hairline-strong)]"
                >
                  <div className="font-medium text-[14px]">{s.title}</div>
                  {s.description && (
                    <div className="mt-1 line-clamp-1 text-[12px] text-[var(--color-body)]">
                      {s.description}
                    </div>
                  )}
                </Link>
              ))}
            </div>
          </section>
        )}

        <section className="feature-card flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="type-mono-eyebrow">{t("masteryOverviewTitle")}</div>
            <Link href="/analytics" className="btn btn-secondary btn-sm no-underline">
              <BarChart3 size={13} />
              <span>Analytics</span>
              <ArrowRight size={13} />
            </Link>
          </div>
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
