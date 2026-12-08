"use client";

import { CalendarClock, RefreshCw, WifiOff } from "lucide-react";
import Link from "next/link";
import { useLocale } from "next-intl";

export default function OfflinePage() {
  const locale = useLocale();
  const isZh = locale === "zh-CN";

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--color-canvas)] px-4">
      <div className="feature-card-elevated w-full max-w-[440px] p-8 text-center">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-[var(--color-hairline)] bg-[var(--color-hairline-soft)] text-[var(--color-ink)]">
          <WifiOff size={20} />
        </div>
        <div className="type-mono-eyebrow mb-1">OFFLINE MODE</div>
        <h1 className="type-heading-md m-0">
          {isZh ? "当前处于离线状态" : "You are currently offline"}
        </h1>
        <p className="mt-2 text-[14px] text-[var(--color-body)]">
          {isZh
            ? "你仍可进入间隔练习室刷取本地已缓存的 FSRS 卡片，恢复联网后系统将自动同步复习进度。"
            : "You can still open Spaced Practice to review cached FSRS cards. Your reviews will sync automatically once you reconnect."}
        </p>

        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link href="/practice" className="btn btn-primary btn-sm no-underline">
            <CalendarClock size={14} />
            <span>{isZh ? "打开离线刷卡" : "Open Offline Practice"}</span>
          </Link>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn btn-secondary btn-sm"
          >
            <RefreshCw size={14} />
            <span>{isZh ? "重试连接" : "Retry"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
