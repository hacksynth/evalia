import {
  Bell,
  CheckCircle2,
  Download,
  Keyboard,
  Loader2,
  RefreshCw,
  Sliders,
} from "lucide-react";
import { useState } from "react";
import {
  checkForUpdates,
  installAvailableUpdate,
  refreshDueStatus,
  updatePreferences,
} from "../lib/desktop-bridge.ts";
import type { DesktopMessages } from "../lib/i18n.ts";
import type {
  DesktopPreferences,
  DesktopStateSnapshot,
  UpdateCheckResult,
} from "../lib/types.ts";

interface SettingsPanelProps {
  state: DesktopStateSnapshot;
  t: DesktopMessages;
  onStateChange: (next: DesktopStateSnapshot) => void;
  onNotice: (kind: "info" | "success" | "error", message: string) => void;
}

export function SettingsPanel({
  state,
  t,
  onStateChange,
  onNotice,
}: SettingsPanelProps) {
  const [draft, setDraft] = useState<DesktopPreferences>(state.preferences);
  const [saving, setSaving] = useState(false);
  const [refreshingDue, setRefreshingDue] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);

  async function handleSave() {
    setSaving(true);
    try {
      const next = await updatePreferences(draft);
      onStateChange(next);
      onNotice("success", t.settings.savedToast);
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "Failed to save preferences.");
    } finally {
      setSaving(false);
    }
  }

  async function handleRefreshDue() {
    setRefreshingDue(true);
    try {
      const dueSummary = await refreshDueStatus();
      onStateChange({ ...state, dueSummary });
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "Failed to check due cards.");
    } finally {
      setRefreshingDue(false);
    }
  }

  async function handleCheckUpdates() {
    setCheckingUpdate(true);
    try {
      const res = await checkForUpdates();
      setUpdateResult(res);
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "Update check failed.");
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function handleInstallUpdate() {
    setInstallingUpdate(true);
    try {
      await installAvailableUpdate();
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "Update install failed.");
      setInstallingUpdate(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em" }}>
          {t.settings.title}
        </h1>
        <button
          type="button"
          className="btn btn-primary"
          disabled={saving}
          onClick={handleSave}
        >
          {saving ? <Loader2 size={14} className="spin" /> : <CheckCircle2 size={14} />}
          <span>{t.common.save}</span>
        </button>
      </div>

      {/* Appearance & Language */}
      <section className="card" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
          <Sliders size={15} />
          <strong>{t.settings.appearance}</strong>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <div>
            <label htmlFor="pref-locale" className="field-label">
              {t.settings.language}
            </label>
            <select
              id="pref-locale"
              className="select"
              value={draft.locale}
              onChange={(e) =>
                setDraft({ ...draft, locale: e.target.value as DesktopPreferences["locale"] })
              }
            >
              <option value="zh-CN">简体中文</option>
              <option value="en">English</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-theme" className="field-label">
              {t.settings.theme}
            </label>
            <select
              id="pref-theme"
              className="select"
              value={draft.theme}
              onChange={(e) =>
                setDraft({ ...draft, theme: e.target.value as DesktopPreferences["theme"] })
              }
            >
              <option value="system">{t.settings.themeSystem}</option>
              <option value="light">{t.settings.themeLight}</option>
              <option value="dark">{t.settings.themeDark}</option>
            </select>
          </div>
        </div>
      </section>

      {/* Window & Shortcut */}
      <section className="card" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
          <Keyboard size={15} />
          <strong>{t.settings.behavior}</strong>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <label
            htmlFor="pref-close-tray"
            style={{ display: "flex", alignItems: "flex-start", gap: 10, cursor: "pointer" }}
          >
            <input
              id="pref-close-tray"
              type="checkbox"
              checked={draft.closeToTray}
              onChange={(e) => setDraft({ ...draft, closeToTray: e.target.checked })}
              style={{ marginTop: 3 }}
            />
            <div>
              <div style={{ fontWeight: 500 }}>{t.settings.closeToTray}</div>
              <div style={{ fontSize: 12.5, color: "var(--color-body)" }}>
                {t.settings.closeToTrayDesc}
              </div>
            </div>
          </label>

          <div>
            <label htmlFor="pref-shortcut" className="field-label">
              {t.settings.quickCaptureShortcut}
            </label>
            <input
              id="pref-shortcut"
              type="text"
              className="input mono"
              value={draft.quickCaptureShortcut}
              onChange={(e) => setDraft({ ...draft, quickCaptureShortcut: e.target.value })}
              placeholder="CommandOrControl+Shift+E"
            />
            <div style={{ fontSize: 12, color: "var(--color-mute)", marginTop: 4 }}>
              {t.settings.quickCaptureShortcutDesc}
            </div>
          </div>
        </div>
      </section>

      {/* Local FSRS Reminders */}
      <section className="card" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
          <Bell size={15} />
          <strong>{t.settings.reminders}</strong>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <label
            htmlFor="pref-notifications"
            style={{ display: "flex", alignItems: "flex-start", gap: 10, cursor: "pointer" }}
          >
            <input
              id="pref-notifications"
              type="checkbox"
              checked={draft.notificationsEnabled}
              onChange={(e) => setDraft({ ...draft, notificationsEnabled: e.target.checked })}
              style={{ marginTop: 3 }}
            />
            <div>
              <div style={{ fontWeight: 500 }}>{t.settings.enableNotifications}</div>
              <div style={{ fontSize: 12.5, color: "var(--color-body)" }}>
                {t.settings.enableNotificationsDesc}
              </div>
            </div>
          </label>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "flex-end",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <div style={{ width: 200 }}>
              <label htmlFor="pref-interval" className="field-label">
                {t.settings.checkInterval}
              </label>
              <input
                id="pref-interval"
                type="number"
                min={5}
                max={240}
                className="input tabular-nums"
                value={draft.reminderIntervalMinutes}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    reminderIntervalMinutes: Math.max(5, Number(e.target.value) || 15),
                  })
                }
              />
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span className="badge badge-neutral tabular-nums">
                {t.settings.dueNow(state.dueSummary.dueCount)}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={refreshingDue}
                onClick={handleRefreshDue}
              >
                <RefreshCw size={13} className={refreshingDue ? "spin" : ""} />
                <span>{t.settings.refreshDueNow}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Auto-Updater */}
      <section className="card" style={{ padding: 18 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Download size={15} />
              <strong>{t.settings.updates}</strong>
              <span className="badge badge-neutral">v{state.appVersion}</span>
            </div>
            <p style={{ margin: "6px 0 0", fontSize: 12.5, color: "var(--color-body)" }}>
              {state.updaterConfigured
                ? t.settings.updaterReady
                : t.settings.updaterNotConfigured}
            </p>
          </div>

          {state.updaterConfigured && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={checkingUpdate}
              onClick={handleCheckUpdates}
            >
              {checkingUpdate ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
              <span>
                {checkingUpdate ? t.settings.checkingUpdates : t.settings.checkUpdatesNow}
              </span>
            </button>
          )}
        </div>

        {updateResult && (
          <div
            className={`alert ${updateResult.available ? "alert-info" : "alert-success"}`}
            style={{ marginTop: 12, justifyContent: "space-between", alignItems: "center" }}
          >
            <span>{updateResult.message}</span>
            {updateResult.available && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={installingUpdate}
                onClick={handleInstallUpdate}
              >
                {installingUpdate && <Loader2 size={13} className="spin" />}
                <span>{t.settings.installUpdate}</span>
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
