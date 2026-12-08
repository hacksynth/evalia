"use client";

import { Check, Copy, Laptop, QrCode, RefreshCw, Smartphone, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import { buildQrSvgPath, encodeQrMatrix } from "@/lib/qr-code";

interface PairingPayload {
  code: string;
  formattedCode: string;
  pairingUri: string;
  serverUrl: string;
  expiresAt: string;
  ttlSeconds: number;
}

interface ClientPairingModalProps {
  open: boolean;
  onClose: () => void;
}

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function ClientPairingModal({ open, onClose }: ClientPairingModalProps) {
  const t = useTranslations("clientPairing");
  const [pairing, setPairing] = useState<PairingPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);

  const fetchPairingCode = useCallback(async () => {
    setLoading(true);
    setError(null);
    setCopiedCode(false);
    try {
      const res = await fetch("/api/client/pairing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => null)) as
        | (PairingPayload & { error?: string })
        | null;
      if (!res.ok || !data?.code) {
        setError(data?.error ?? t("generateError"));
        return;
      }
      setPairing(data);
      const diff = Math.max(0, Math.round((new Date(data.expiresAt).getTime() - Date.now()) / 1000));
      setRemainingSeconds(diff);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("generateError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!open) return;
    void fetchPairingCode();
  }, [open, fetchPairingCode]);

  useEffect(() => {
    if (!open || !pairing) return;
    const timer = window.setInterval(() => {
      const diff = Math.max(
        0,
        Math.round((new Date(pairing.expiresAt).getTime() - Date.now()) / 1000),
      );
      setRemainingSeconds(diff);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, pairing]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const qrSvg = useMemo(() => {
    if (!pairing?.pairingUri) return null;
    try {
      const { modules } = encodeQrMatrix(pairing.pairingUri);
      return buildQrSvgPath(modules, 4);
    } catch {
      return null;
    }
  }, [pairing?.pairingUri]);

  async function handleCopyCode() {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(pairing.formattedCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  }

  if (!open) return null;

  const expired = Boolean(pairing) && remainingSeconds <= 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="client-pairing-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div className="feature-card-elevated relative w-full max-w-[440px] p-6">
        <button
          type="button"
          onClick={onClose}
          className="btn btn-icon-circular absolute top-4 right-4"
          aria-label={t("close")}
        >
          <X size={14} />
        </button>

        <div className="mb-4 flex items-center gap-2">
          <QrCode size={16} className="text-[var(--color-ink)]" />
          <span className="type-mono-eyebrow">{t("eyebrow")}</span>
        </div>

        <h2 id="client-pairing-title" className="type-heading-md m-0">
          {t("title")}
        </h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--color-body)]">
          {t("description")}
        </p>

        <div className="mt-5 flex flex-col items-center">
          <div className="relative flex h-[216px] w-[216px] items-center justify-center rounded-[10px] border border-[var(--color-hairline)] bg-white p-3 shadow-xs">
            {loading && !pairing ? (
              <RefreshCw size={22} className="animate-spin text-[#555]" />
            ) : qrSvg ? (
              <svg
                viewBox={`0 0 ${qrSvg.viewBoxSize} ${qrSvg.viewBoxSize}`}
                className={`h-full w-full transition-opacity ${expired ? "opacity-20" : "opacity-100"}`}
                shapeRendering="crispEdges"
                role="img"
                aria-label={t("qrAlt")}
              >
                <rect width={qrSvg.viewBoxSize} height={qrSvg.viewBoxSize} fill="#ffffff" />
                <path d={qrSvg.pathData} fill="#111111" />
              </svg>
            ) : (
              <span className="text-center text-[12px] text-[#666]">{t("qrUnavailable")}</span>
            )}

            {expired && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-[10px] bg-white/85 p-4 text-center">
                <span className="text-[13px] font-medium text-[#111]">{t("expired")}</span>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void fetchPairingCode()}
                  className="btn btn-primary btn-sm"
                >
                  <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
                  <span>{t("refresh")}</span>
                </button>
              </div>
            )}
          </div>

          {pairing && (
            <div className="mt-4 w-full rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--color-mute)]">
                  {t("shortCodeLabel")}
                </span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    expired ? "text-[var(--color-error-deep)]" : "text-[var(--color-mute)]"
                  }`}
                >
                  {expired
                    ? t("expired")
                    : t("expiresIn", { time: formatCountdown(remainingSeconds) })}
                </span>
              </div>

              <div className="mt-2 flex items-center justify-between gap-2">
                <code className="font-mono text-[22px] font-semibold tracking-[0.22em] text-[var(--color-ink)] select-all">
                  {pairing.formattedCode}
                </code>
                <button
                  type="button"
                  disabled={expired}
                  onClick={() => void handleCopyCode()}
                  className="btn btn-secondary btn-sm"
                >
                  {copiedCode ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedCode ? t("copied") : t("copy")}</span>
                </button>
              </div>

              <div className="mt-2.5 truncate border-t border-[var(--color-hairline)] pt-2 font-mono text-[11px] text-[var(--color-mute)]">
                {pairing.serverUrl}
              </div>
            </div>
          )}

          {error && (
            <div className="mt-3 w-full rounded-[6px] bg-[var(--color-error-soft)] px-3 py-2 text-[13px] text-[var(--color-error-deep)]">
              {error}
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-hairline)] pt-4">
          <div className="flex items-center gap-3 text-[12px] text-[var(--color-mute)]">
            <span className="inline-flex items-center gap-1">
              <Smartphone size={13} />
              <span>{t("mobileHint")}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Laptop size={13} />
              <span>{t("desktopHint")}</span>
            </span>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchPairingCode()}
            className="btn btn-secondary btn-sm"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            <span>{t("refresh")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
