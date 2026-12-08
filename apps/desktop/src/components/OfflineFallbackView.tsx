import { Loader2, RefreshCw, Server, WifiOff } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { openWorkspace } from "../lib/desktop-bridge.ts";
import { createDesktopSdkClient } from "../lib/desktop-client.ts";
import type { DesktopMessages } from "../lib/i18n.ts";
import type { DesktopStateSnapshot, OfflinePayload } from "../lib/types.ts";
import { LogoMark } from "./LogoMark.tsx";

interface OfflineFallbackViewProps {
  state: DesktopStateSnapshot;
  payload: OfflinePayload | null;
  t: DesktopMessages;
  onSwitchInstance: () => void;
}

export function OfflineFallbackView({
  state,
  payload,
  t,
  onSwitchInstance,
}: OfflineFallbackViewProps) {
  const activeInstance =
    state.instances.find((i) => i.id === (payload?.instanceId ?? state.activeInstanceId)) ??
    state.instances[0] ??
    null;

  const targetUrl = payload?.serverUrl ?? activeInstance?.serverUrl ?? "";
  const targetName = payload?.instanceName ?? activeInstance?.name ?? "Evalia";

  const [retrying, setRetrying] = useState(false);
  const [countdown, setCountdown] = useState(15);
  const [lastError, setLastError] = useState(payload?.reason ?? "");

  const handleRetry = useCallback(async () => {
    if (!activeInstance || !targetUrl) return;
    setRetrying(true);
    try {
      const sdk = createDesktopSdkClient({
        baseUrl: targetUrl,
        appVersion: state.appVersion,
      });
      await sdk.health();
      await openWorkspace(activeInstance.id, "/");
    } catch (err) {
      setLastError(err instanceof Error ? err.message : "Still unreachable.");
      setCountdown(15);
    } finally {
      setRetrying(false);
    }
  }, [activeInstance, state.appVersion, targetUrl]);

  useEffect(() => {
    if (!activeInstance) return;
    const timer = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          void handleRetry();
          return 15;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeInstance, handleRetry]);

  return (
    <div
      style={{
        minHeight: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <div className="card-elevated" style={{ width: "100%", maxWidth: 480, padding: 28 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
          <LogoMark size={24} />
          <span className="eyebrow">{t.appName}</span>
        </div>

        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            background: "var(--color-error-soft)",
            color: "var(--color-error-deep)",
            display: "grid",
            placeItems: "center",
            marginBottom: 14,
          }}
        >
          <WifiOff size={20} />
        </div>

        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em" }}>
          {t.offline.title}
        </h1>
        <p style={{ margin: "8px 0 18px", fontSize: 13.5, color: "var(--color-body)" }}>
          {t.offline.subtitle}
        </p>

        {targetUrl && (
          <div
            style={{
              padding: "10px 12px",
              borderRadius: 6,
              background: "var(--color-hairline-soft)",
              border: "1px solid var(--color-hairline)",
              marginBottom: 14,
              fontSize: 12.5,
            }}
          >
            <div style={{ color: "var(--color-mute)", marginBottom: 3 }}>
              {t.offline.targetServer}
            </div>
            <div style={{ fontWeight: 500 }}>{targetName}</div>
            <div className="mono" style={{ color: "var(--color-body)", marginTop: 2 }}>
              {targetUrl}
            </div>
            {lastError && (
              <div
                className="mono"
                style={{
                  color: "var(--color-error-deep)",
                  marginTop: 8,
                  paddingTop: 8,
                  borderTop: "1px solid var(--color-hairline)",
                  wordBreak: "break-word",
                }}
              >
                {t.offline.errorDetail}: {lastError}
              </div>
            )}
          </div>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={retrying || !activeInstance}
            onClick={() => void handleRetry()}
          >
            {retrying ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
            <span>{retrying ? t.offline.retrying : t.offline.retryNow}</span>
          </button>

          <button type="button" className="btn btn-secondary" onClick={onSwitchInstance}>
            <Server size={14} />
            <span>{t.offline.switchInstance}</span>
          </button>
        </div>

        {activeInstance && (
          <div
            className="tabular-nums"
            style={{ marginTop: 14, fontSize: 12, color: "var(--color-mute)" }}
          >
            {t.offline.autoRetry(countdown)}
          </div>
        )}
      </div>
    </div>
  );
}
