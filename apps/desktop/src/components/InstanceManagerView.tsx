import { type ClientBootstrapInfo, validateInstanceUrl } from "@evalia/sdk";
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ExternalLink,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  QrCode,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { parsePairingInput, suggestInstanceName } from "../lib/deep-link.ts";
import {
  clearInstanceToken,
  deleteInstance,
  openWorkspace,
  saveInstanceToken,
  setActiveInstance,
  startBrowserOAuth,
  upsertInstance,
} from "../lib/desktop-bridge.ts";
import { createDesktopSdkClient } from "../lib/desktop-client.ts";
import type { DesktopMessages } from "../lib/i18n.ts";
import type { DesktopInstanceRecord, DesktopStateSnapshot } from "../lib/types.ts";

interface InstanceManagerViewProps {
  state: DesktopStateSnapshot;
  t: DesktopMessages;
  onStateChange: (next: DesktopStateSnapshot) => void;
  onNotice: (kind: "info" | "success" | "error", message: string) => void;
}

interface EditorState {
  id: string | null;
  name: string;
  serverUrl: string;
  probed: {
    normalizedUrl: string;
    insecureLan: boolean;
    warning?: string;
    bootstrap: ClientBootstrapInfo;
  } | null;
}

function createInstanceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `inst_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function InstanceManagerView({
  state,
  t,
  onStateChange,
  onNotice,
}: InstanceManagerViewProps) {
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);

  const [pairingMode, setPairingMode] = useState(false);
  const [pairingServerUrl, setPairingServerUrl] = useState("");
  const [pairingCodeInput, setPairingCodeInput] = useState("");
  const [pairingLoading, setPairingLoading] = useState(false);
  const [pairingError, setPairingError] = useState<string | null>(null);

  const [authModalInstance, setAuthModalInstance] = useState<{
    instance: DesktopInstanceRecord;
    bootstrap: ClientBootstrapInfo;
  } | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);

  async function handleProbeEditorUrl() {
    if (!editor) return;
    setProbeError(null);
    const validated = validateInstanceUrl(editor.serverUrl);
    if (!validated.ok) {
      setProbeError(validated.message);
      return;
    }

    setProbing(true);
    try {
      const sdk = createDesktopSdkClient({
        baseUrl: validated.normalizedUrl,
        appVersion: state.appVersion,
      });
      const bootstrap = await sdk.bootstrap();
      setEditor({
        ...editor,
        serverUrl: validated.normalizedUrl,
        name: editor.name.trim() || suggestInstanceName(validated.normalizedUrl),
        probed: {
          normalizedUrl: validated.normalizedUrl,
          insecureLan: validated.insecureLan,
          warning: validated.warning,
          bootstrap,
        },
      });
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : "Failed to reach Evalia server.");
    } finally {
      setProbing(false);
    }
  }

  async function handleSaveEditor(openAfter = false) {
    if (!editor) return;
    setProbeError(null);
    const validated = validateInstanceUrl(editor.serverUrl);
    if (!validated.ok) {
      setProbeError(validated.message);
      return;
    }

    let bootstrap = editor.probed?.bootstrap;
    if (!bootstrap) {
      setProbing(true);
      try {
        const sdk = createDesktopSdkClient({
          baseUrl: validated.normalizedUrl,
          appVersion: state.appVersion,
        });
        bootstrap = await sdk.bootstrap();
      } catch (err) {
        setProbeError(err instanceof Error ? err.message : "Failed to probe Evalia instance.");
        setProbing(false);
        return;
      }
      setProbing(false);
    }

    const id = editor.id ?? createInstanceId();
    const nextState = await upsertInstance({
      id,
      name: editor.name.trim() || suggestInstanceName(validated.normalizedUrl),
      serverUrl: validated.normalizedUrl,
      insecureLan: validated.insecureLan,
      version: bootstrap.version,
      authMode: bootstrap.authMode,
    });
    onStateChange(nextState);
    setEditor(null);

    if (openAfter) {
      const saved = nextState.instances.find((i) => i.id === id);
      if (saved) {
        await handleConnectInstance(saved, bootstrap);
      }
    }
  }

  async function handleRedeemPairing() {
    setPairingError(null);
    const parsed = parsePairingInput(pairingCodeInput, pairingServerUrl);
    if (!parsed.ok) {
      setPairingError(parsed.error);
      return;
    }

    setPairingLoading(true);
    try {
      const sdk = createDesktopSdkClient({
        baseUrl: parsed.serverUrl,
        appVersion: state.appVersion,
      });
      const [bootstrap, session] = await Promise.all([
        sdk.bootstrap(),
        sdk.redeemPairingCode({
          code: parsed.code,
          deviceName: "Evalia Desktop",
        }),
      ]);

      const existing = state.instances.find((i) => i.serverUrl === parsed.serverUrl);
      const id = existing?.id ?? createInstanceId();
      await upsertInstance({
        id,
        name: existing?.name || suggestInstanceName(parsed.serverUrl),
        serverUrl: parsed.serverUrl,
        insecureLan: parsed.insecureLan,
        version: bootstrap.version,
        authMode: bootstrap.authMode,
        userEmail: session.user.email,
        userName: session.user.name,
        lastConnectedAt: new Date().toISOString(),
      });
      const afterToken = await saveInstanceToken(
        id,
        session.token,
        session.user.email,
        session.user.name,
      );
      const afterActive = await setActiveInstance(id);
      onStateChange(afterActive ?? afterToken);
      setPairingMode(false);
      setPairingCodeInput("");
      setPairingServerUrl("");
      onNotice("success", `${session.user.name} (${session.user.email})`);
      await openWorkspace(id, "/");
    } catch (err) {
      setPairingError(err instanceof Error ? err.message : "Pairing code redemption failed.");
    } finally {
      setPairingLoading(false);
    }
  }

  async function handleConnectInstance(
    instance: DesktopInstanceRecord,
    knownBootstrap?: ClientBootstrapInfo,
  ) {
    setConnectingId(instance.id);
    try {
      let bootstrap = knownBootstrap;
      if (!bootstrap) {
        const sdk = createDesktopSdkClient({
          baseUrl: instance.serverUrl,
          appVersion: state.appVersion,
        });
        bootstrap = await sdk.bootstrap();
        const updated = await upsertInstance({
          ...instance,
          version: bootstrap.version,
          authMode: bootstrap.authMode,
        });
        onStateChange(updated);
      }

      const activated = await setActiveInstance(instance.id);
      onStateChange(activated);

      if (bootstrap.authMode === "local_single_user" || instance.hasToken) {
        await openWorkspace(instance.id, "/");
        return;
      }

      setAuthError(null);
      setEmail("");
      setPassword("");
      setAuthModalInstance({ instance, bootstrap });
    } catch (err) {
      onNotice(
        "error",
        err instanceof Error ? err.message : `Cannot reach ${instance.serverUrl}`,
      );
    } finally {
      setConnectingId(null);
    }
  }

  async function handleEmailSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (!authModalInstance) return;
    setAuthError(null);
    setAuthBusy(true);
    try {
      const { instance } = authModalInstance;
      const sdk = createDesktopSdkClient({
        baseUrl: instance.serverUrl,
        appVersion: state.appVersion,
      });
      const session = await sdk.signInWithEmail({ email, password });
      const next = await saveInstanceToken(
        instance.id,
        session.token,
        session.user.email,
        session.user.name,
      );
      onStateChange(next);
      setAuthModalInstance(null);
      await openWorkspace(instance.id, "/");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleBrowserOAuth(provider: string) {
    if (!authModalInstance) return;
    setAuthError(null);
    setAuthBusy(true);
    try {
      await startBrowserOAuth(authModalInstance.instance.id, provider);
      onNotice("info", t.instances.oauthWaiting);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Failed to launch system browser.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleRemoveInstance(instance: DesktopInstanceRecord) {
    if (!window.confirm(t.instances.removeConfirm(instance.name))) return;
    const next = await deleteInstance(instance.id);
    onStateChange(next);
  }

  async function handleClearToken(instance: DesktopInstanceRecord) {
    const next = await clearInstanceToken(instance.id);
    onStateChange(next);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em" }}>
            {t.instances.title}
          </h1>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--color-body)" }}>
            {t.subtitle}
          </p>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setEditor(null);
              setPairingError(null);
              setPairingMode((prev) => !prev);
            }}
          >
            <QrCode size={15} />
            <span>{t.instances.pairWithCode}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setPairingMode(false);
              setProbeError(null);
              setEditor({ id: null, name: "", serverUrl: "", probed: null });
            }}
          >
            <Plus size={15} />
            <span>{t.instances.addInstance}</span>
          </button>
        </div>
      </div>

      {pairingMode && (
        <div className="card-elevated" style={{ padding: 18 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 12,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <QrCode size={16} />
              <strong style={{ fontSize: 14.5 }}>{t.instances.pairWithCode}</strong>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setPairingMode(false)}
            >
              {t.common.cancel}
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>
              <label htmlFor="pair-code-input" className="field-label">
                {t.instances.pairingCodeLabel}
              </label>
              <input
                id="pair-code-input"
                type="text"
                className="input mono"
                value={pairingCodeInput}
                onChange={(e) => setPairingCodeInput(e.target.value)}
                placeholder={t.instances.pairingCodePlaceholder}
              />
            </div>
            <div>
              <label htmlFor="pair-server-url" className="field-label">
                {t.instances.serverUrlLabel}
              </label>
              <input
                id="pair-server-url"
                type="text"
                className="input"
                value={pairingServerUrl}
                onChange={(e) => setPairingServerUrl(e.target.value)}
                placeholder={t.instances.serverUrlPlaceholder}
                disabled={pairingCodeInput.trim().toLowerCase().startsWith("evalia://")}
              />
            </div>
          </div>

          {pairingError && (
            <div className="alert alert-error" style={{ marginTop: 12 }}>
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{pairingError}</span>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={pairingLoading || !pairingCodeInput.trim()}
              onClick={handleRedeemPairing}
            >
              {pairingLoading ? <Loader2 size={14} className="spin" /> : <Link2 size={14} />}
              <span>{t.instances.redeemAndConnect}</span>
            </button>
          </div>
        </div>
      )}

      {editor && (
        <div className="card-elevated" style={{ padding: 18 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 12,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Server size={16} />
              <strong style={{ fontSize: 14.5 }}>
                {editor.id ? t.common.edit : t.instances.addInstance}
              </strong>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setEditor(null)}
            >
              {t.common.cancel}
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
            <div>
              <label htmlFor="inst-server-url" className="field-label">
                {t.instances.serverUrlLabel}
              </label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  id="inst-server-url"
                  type="text"
                  className="input"
                  value={editor.serverUrl}
                  onChange={(e) =>
                    setEditor({ ...editor, serverUrl: e.target.value, probed: null })
                  }
                  placeholder={t.instances.serverUrlPlaceholder}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={probing || !editor.serverUrl.trim()}
                  onClick={handleProbeEditorUrl}
                >
                  {probing ? <Loader2 size={14} className="spin" /> : <Globe size={14} />}
                  <span>{probing ? t.instances.probing : t.instances.probeServer}</span>
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="inst-display-name" className="field-label">
                {t.instances.instanceNameLabel}
              </label>
              <input
                id="inst-display-name"
                type="text"
                className="input"
                value={editor.name}
                onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                placeholder={t.instances.instanceNamePlaceholder}
              />
            </div>
          </div>

          {probeError && (
            <div className="alert alert-error" style={{ marginTop: 12 }}>
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{probeError}</span>
            </div>
          )}

          {editor.probed && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
              <div className="alert alert-success">
                <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>{t.instances.probeSuccess(editor.probed.bootstrap.version)}</strong>
                  <div style={{ fontSize: 12, opacity: 0.9, marginTop: 2 }}>
                    {editor.probed.bootstrap.authMode === "local_single_user"
                      ? t.common.localMode
                      : `OAuth: ${editor.probed.bootstrap.oauthProviders.join(", ") || "Email"}`}
                  </div>
                </div>
              </div>

              {editor.probed.insecureLan && (
                <div className="alert alert-warning">
                  <ShieldAlert size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>{t.instances.lanWarningTitle}</strong>
                    <div style={{ fontSize: 12, marginTop: 2 }}>{t.instances.lanWarningDesc}</div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={probing || !editor.serverUrl.trim()}
              onClick={() => handleSaveEditor(false)}
            >
              {t.instances.saveInstance}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={probing || !editor.serverUrl.trim()}
              onClick={() => handleSaveEditor(true)}
            >
              <ArrowUpRight size={14} />
              <span>{t.instances.connectNow}</span>
            </button>
          </div>
        </div>
      )}

      {authModalInstance && (
        <div className="card-elevated" style={{ padding: 20 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 14,
            }}
          >
            <div>
              <div className="eyebrow">{authModalInstance.instance.serverUrl}</div>
              <strong style={{ fontSize: 15 }}>
                {t.instances.signInMethods} — {authModalInstance.instance.name}
              </strong>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setAuthModalInstance(null)}
            >
              {t.common.cancel}
            </button>
          </div>

          {authModalInstance.instance.insecureLan && (
            <div className="alert alert-warning" style={{ marginBottom: 12 }}>
              <ShieldAlert size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{t.instances.lanWarningDesc}</span>
            </div>
          )}

          {(authModalInstance.bootstrap.oauthProviders.length > 0 ||
            authModalInstance.bootstrap.ssoProviders.length > 0) && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
              {authModalInstance.bootstrap.oauthProviders.map((provider) => (
                <button
                  key={provider}
                  type="button"
                  className="btn btn-secondary"
                  disabled={authBusy}
                  onClick={() => handleBrowserOAuth(provider)}
                >
                  <ExternalLink size={14} />
                  <span>
                    {t.instances.continueWithOAuth(
                      provider === "github" ? "GitHub" : provider === "google" ? "Google" : provider,
                    )}
                  </span>
                </button>
              ))}
              {authModalInstance.bootstrap.ssoProviders.map((sso) => (
                <button
                  key={sso.providerId}
                  type="button"
                  className="btn btn-secondary"
                  disabled={authBusy}
                  onClick={() => handleBrowserOAuth(sso.providerId)}
                >
                  <Building2 size={14} />
                  <span>{t.instances.continueWithOAuth(sso.name)}</span>
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={handleEmailSignIn}
            style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 10, alignItems: "end" }}
          >
            <div>
              <label htmlFor="auth-email" className="field-label">
                {t.instances.emailLabel}
              </label>
              <input
                id="auth-email"
                type="email"
                required
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
            </div>
            <div>
              <label htmlFor="auth-password" className="field-label">
                {t.instances.passwordLabel}
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={8}
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={authBusy}>
              {authBusy ? <Loader2 size={14} className="spin" /> : <KeyRound size={14} />}
              <span>{t.instances.signInAndOpen}</span>
            </button>
          </form>

          {authError && (
            <div className="alert alert-error" style={{ marginTop: 12 }}>
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{authError}</span>
            </div>
          )}

          <div
            style={{
              marginTop: 14,
              paddingTop: 12,
              borderTop: "1px solid var(--color-hairline)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 10,
            }}
          >
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                const targetUrl = authModalInstance.instance.serverUrl;
                setAuthModalInstance(null);
                setPairingServerUrl(targetUrl);
                setPairingMode(true);
              }}
            >
              <QrCode size={14} />
              <span>{t.instances.pairWithCode}</span>
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={async () => {
                const id = authModalInstance.instance.id;
                setAuthModalInstance(null);
                await openWorkspace(id, "/");
              }}
            >
              <ArrowUpRight size={14} />
              <span>{t.instances.openWebViewLogin}</span>
            </button>
          </div>
        </div>
      )}

      {state.instances.length === 0 ? (
        <div
          className="card"
          style={{
            padding: "40px 24px",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: "var(--color-hairline-soft)",
              display: "grid",
              placeItems: "center",
              color: "var(--color-ink)",
            }}
          >
            <Server size={20} />
          </div>
          <div>
            <div style={{ fontSize: 15.5, fontWeight: 600 }}>{t.instances.emptyTitle}</div>
            <p
              style={{
                margin: "6px auto 0",
                maxWidth: 460,
                fontSize: 13,
                color: "var(--color-body)",
              }}
            >
              {t.instances.emptyDesc}
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setEditor({ id: null, name: "", serverUrl: "", probed: null })}
            >
              <Plus size={15} />
              <span>{t.instances.addInstance}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setPairingMode(true)}
            >
              <QrCode size={15} />
              <span>{t.instances.pairWithCode}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="instance-grid">
          {state.instances.map((instance) => {
            const isActive = state.activeInstanceId === instance.id;
            const isConnecting = connectingId === instance.id;
            return (
              <div
                key={instance.id}
                className="card instance-card"
                data-active={isActive ? "true" : "false"}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        fontWeight: 600,
                        fontSize: 15,
                      }}
                    >
                      <span
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {instance.name}
                      </span>
                      {isActive && <span className="badge badge-link">{t.common.active}</span>}
                    </div>
                    <div
                      className="mono"
                      style={{
                        fontSize: 12,
                        color: "var(--color-mute)",
                        marginTop: 3,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={instance.serverUrl}
                    >
                      {instance.serverUrl}
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {instance.insecureLan ? (
                    <span className="badge badge-warning" title={t.instances.lanWarningDesc}>
                      <ShieldAlert size={11} />
                      {t.common.lanWarningBadge}
                    </span>
                  ) : (
                    <span className="badge badge-success">
                      <ShieldCheck size={11} />
                      {t.common.httpsBadge}
                    </span>
                  )}

                  {instance.version && (
                    <span className="badge badge-neutral">v{instance.version}</span>
                  )}

                  {instance.authMode === "local_single_user" ? (
                    <span className="badge badge-neutral">{t.common.localMode}</span>
                  ) : instance.hasToken ? (
                    <span className="badge badge-success">{t.common.signedIn}</span>
                  ) : (
                    <span className="badge badge-neutral">{t.common.signedOut}</span>
                  )}
                </div>

                {instance.userEmail && (
                  <div style={{ fontSize: 12.5, color: "var(--color-body)" }}>
                    {instance.userName ? `${instance.userName} · ` : ""}
                    <span className="mono">{instance.userEmail}</span>
                  </div>
                )}

                <div
                  style={{
                    marginTop: "auto",
                    paddingTop: 10,
                    borderTop: "1px solid var(--color-hairline)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={isConnecting}
                    onClick={() => handleConnectInstance(instance)}
                  >
                    {isConnecting ? (
                      <Loader2 size={13} className="spin" />
                    ) : (
                      <ArrowUpRight size={13} />
                    )}
                    <span>
                      {isConnecting ? t.instances.connecting : t.instances.connectNow}
                    </span>
                  </button>

                  <div style={{ display: "flex", gap: 4 }}>
                    {instance.hasToken && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        title={t.instances.signOutToken}
                        onClick={() => handleClearToken(instance)}
                      >
                        <LogOut size={14} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      title={t.common.edit}
                      onClick={() => {
                        setPairingMode(false);
                        setProbeError(null);
                        setEditor({
                          id: instance.id,
                          name: instance.name,
                          serverUrl: instance.serverUrl,
                          probed: null,
                        });
                      }}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      title={t.common.delete}
                      onClick={() => handleRemoveInstance(instance)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
