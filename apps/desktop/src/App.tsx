import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Info,
  Loader2,
  Server,
  Settings,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { InstanceManagerView } from "./components/InstanceManagerView.tsx";
import { LogoMark } from "./components/LogoMark.tsx";
import { OfflineFallbackView } from "./components/OfflineFallbackView.tsx";
import { QuickCaptureView } from "./components/QuickCaptureView.tsx";
import { SettingsPanel } from "./components/SettingsPanel.tsx";
import { type DesktopShellView, resolveShellView } from "./lib/deep-link.ts";
import {
  getDesktopState,
  getOfflinePayload,
  openQuickCaptureWindow,
  openWorkspace,
  subscribeDesktopEvents,
} from "./lib/desktop-bridge.ts";
import { getMessages } from "./lib/i18n.ts";
import type { DesktopStateSnapshot, OfflinePayload } from "./lib/types.ts";

type ShellTab = "instances" | "settings";

interface NoticeBanner {
  kind: "info" | "success" | "error";
  message: string;
}

export function App() {
  const [view, setView] = useState<DesktopShellView>(() =>
    resolveShellView(window.location.search, window.location.hash),
  );
  const [tab, setTab] = useState<ShellTab>("instances");
  const [state, setState] = useState<DesktopStateSnapshot | null>(null);
  const [offlinePayload, setOfflinePayload] = useState<OfflinePayload | null>(null);
  const [notice, setNotice] = useState<NoticeBanner | null>(null);

  const loadInitialState = useCallback(async () => {
    const [snapshot, offline] = await Promise.all([getDesktopState(), getOfflinePayload()]);
    setState(snapshot);
    if (offline) {
      setOfflinePayload(offline);
    }
  }, []);

  useEffect(() => {
    void loadInitialState();
  }, [loadInitialState]);

  useEffect(() => {
    const onHashChange = () => {
      setView(resolveShellView(window.location.search, window.location.hash));
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void subscribeDesktopEvents({
      onStateUpdated: (next) => setState(next),
      onOffline: (payload) => {
        setOfflinePayload(payload);
        setView("offline");
      },
      onAuthCompleted: (ev) => {
        setNotice({
          kind: "success",
          message: `${ev.user.name} (${ev.user.email})`,
        });
        void loadInitialState();
      },
      onDeepLinkNotice: (ev) => {
        const kind =
          ev.kind === "oauth_error" || ev.kind === "pairing_error"
            ? "error"
            : ev.kind === "oauth_success" || ev.kind === "pairing_success"
              ? "success"
              : "info";
        setNotice({ kind, message: ev.message });
      },
      onShowView: (nextView) => {
        if (nextView === "offline") {
          setView("offline");
        } else if (nextView === "quick-capture") {
          setView("quick-capture");
        } else if (nextView === "settings") {
          setView("instances");
          setTab("settings");
        } else {
          setView("instances");
          setTab("instances");
        }
      },
    }).then((unsub) => {
      cleanup = unsub;
    });
    return () => cleanup?.();
  }, [loadInitialState]);

  useEffect(() => {
    const theme = state?.preferences.theme ?? "system";
    const root = document.documentElement;
    const apply = () => {
      const dark =
        theme === "dark" ||
        (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      root.classList.toggle("dark", dark);
    };
    apply();
    if (theme === "system") {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", apply);
      return () => mq.removeEventListener("change", apply);
    }
  }, [state?.preferences.theme]);

  if (!state) {
    return (
      <div
        style={{
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 10,
          color: "var(--color-body)",
        }}
      >
        <Loader2 size={16} className="spin" />
        <span>Loading Evalia…</span>
      </div>
    );
  }

  const t = getMessages(state.preferences.locale);
  const activeInstance =
    state.instances.find((i) => i.id === state.activeInstanceId) ?? null;

  if (view === "quick-capture") {
    return <QuickCaptureView state={state} t={t} />;
  }

  if (view === "offline") {
    return (
      <OfflineFallbackView
        state={state}
        payload={offlinePayload}
        t={t}
        onSwitchInstance={() => {
          setView("instances");
          setTab("instances");
        }}
      />
    );
  }

  return (
    <div className="shell-layout">
      <header className="topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <LogoMark size={22} />
            <strong style={{ fontSize: 14 }}>{t.appName}</strong>
            <span className="badge badge-neutral">v{state.appVersion}</span>
          </div>

          <div className="segmented" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "instances"}
              className="segmented-btn"
              data-active={tab === "instances"}
              onClick={() => setTab("instances")}
            >
              <Server size={13} />
              <span>{t.tabs.instances}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "settings"}
              className="segmented-btn"
              data-active={tab === "settings"}
              onClick={() => setTab("settings")}
            >
              <Settings size={13} />
              <span>{t.tabs.settings}</span>
            </button>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {state.dueSummary.dueCount > 0 && (
            <span className="badge badge-link tabular-nums">
              <Bell size={11} />
              {t.common.dueBadge(state.dueSummary.dueCount)}
            </span>
          )}

          {activeInstance && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void openQuickCaptureWindow()}
              >
                <Zap size={13} />
                <span>{t.common.quickCapture}</span>
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void openWorkspace(activeInstance.id, "/")}
              >
                <ArrowUpRight size={13} />
                <span>{t.common.openWorkspace}</span>
              </button>
            </>
          )}
        </div>
      </header>

      <main className="shell-content">
        {notice && (
          <div
            className={`alert ${
              notice.kind === "error"
                ? "alert-error"
                : notice.kind === "success"
                  ? "alert-success"
                  : "alert-info"
            }`}
            style={{
              marginBottom: 16,
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {notice.kind === "error" ? (
                <AlertTriangle size={15} />
              ) : notice.kind === "success" ? (
                <CheckCircle2 size={15} />
              ) : (
                <Info size={15} />
              )}
              <span>{notice.message}</span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={() => setNotice(null)}
              aria-label={t.common.close}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {tab === "instances" ? (
          <InstanceManagerView
            state={state}
            t={t}
            onStateChange={setState}
            onNotice={(kind, message) => setNotice({ kind, message })}
          />
        ) : (
          <SettingsPanel
            state={state}
            t={t}
            onStateChange={setState}
            onNotice={(kind, message) => setNotice({ kind, message })}
          />
        )}
      </main>
    </div>
  );
}
