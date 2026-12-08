"use client";

import {
  BarChart3,
  BookOpen,
  CalendarClock,
  FileCheck2,
  Languages,
  LayoutDashboard,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useTheme } from "@/components/theme-provider";
import { authClient } from "@/lib/auth-client";
import type { EvaliaSessionUser } from "@/server/auth";

interface AppShellProps {
  user: EvaliaSessionUser;
  children: React.ReactNode;
}

export function AppShell({ user, children }: AppShellProps) {
  const t = useTranslations();
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);

  const navItems = [
    { href: "/", label: t("nav.today"), icon: LayoutDashboard },
    { href: "/subjects", label: t("nav.subjects"), icon: BookOpen },
    { href: "/practice", label: t("nav.practice"), icon: CalendarClock },
    { href: "/exams", label: t("nav.exams"), icon: FileCheck2 },
    { href: "/analytics", label: t("nav.analytics"), icon: BarChart3 },
    { href: "/settings", label: t("nav.settings"), icon: Settings },
  ];

  async function handleLocaleToggle() {
    const nextLocale = locale === "zh-CN" ? "en" : "zh-CN";
    await fetch("/api/locale", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locale: nextLocale }),
    });
    router.refresh();
  }

  async function handleSignOut() {
    await authClient.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="shell-app">
      <aside className="app-sidebar" data-collapsed={collapsed ? "true" : "false"}>
        <div className="mb-4 flex items-center justify-between px-1.5">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-[var(--color-ink)] no-underline"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-[var(--color-primary)] font-mono text-[12px] font-semibold text-[var(--color-on-primary)]">
              ▲
            </span>
            {!collapsed && <span>{t("common.appName")}</span>}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="btn btn-icon-circular"
            aria-label={t("nav.collapseSidebar")}
            title={t("nav.collapseSidebar")}
          >
            {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="nav-item"
                data-active={active ? "true" : "false"}
                title={collapsed ? item.label : undefined}
              >
                <Icon size={15} className="shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="mt-4 border-t border-[var(--color-hairline)] pt-3">
          {!collapsed && (
            <div className="mb-2 px-2">
              <div className="truncate text-[13px] font-medium text-[var(--color-ink)]">
                {user.name}
              </div>
              <div className="truncate font-mono text-[11px] text-[var(--color-mute)]">
                {user.isLocalSingleUser ? t("common.localModeBadge") : user.email}
              </div>
            </div>
          )}
          {!user.isLocalSingleUser && (
            <button
              type="button"
              onClick={handleSignOut}
              className="nav-item w-full cursor-pointer bg-transparent text-left"
              title={collapsed ? t("common.signOut") : undefined}
            >
              <LogOut size={15} className="shrink-0" />
              {!collapsed && <span>{t("common.signOut")}</span>}
            </button>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="top-header">
          <div className="flex items-center gap-2 text-[13px] text-[var(--color-body)]">
            <span className="font-medium text-[var(--color-ink)]">
              {t("common.appName")}
            </span>
            <span className="text-[var(--color-faint)]">/</span>
            <span>
              {navItems.find((i) =>
                i.href === "/" ? pathname === "/" : pathname.startsWith(i.href),
              )?.label ?? t("nav.today")}
            </span>
            {user.isLocalSingleUser && (
              <span className="badge-mastery ml-2" data-status="learning">
                {t("common.localModeBadge")}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleLocaleToggle}
              className="btn btn-secondary btn-sm"
              aria-label={t("nav.switchLocale")}
              title={t("nav.switchLocale")}
            >
              <Languages size={14} />
              <span>{locale === "zh-CN" ? "EN" : "中文"}</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="btn btn-icon-circular"
              aria-label={t("nav.switchTheme")}
              title={t("nav.switchTheme")}
            >
              {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
            </button>
          </div>
        </header>

        <main className="shell-app-main">{children}</main>
      </div>
    </div>
  );
}
