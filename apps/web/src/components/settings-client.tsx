"use client";

import type { OidcProviderPreset, OidcProviderPublicInfo } from "@evalia/core";
import { Building2, CheckCircle2, HardDrive, Plus, QrCode, Trash2, XCircle, Zap } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { ClientPairingModal } from "@/components/client-pairing-modal";
import { useTheme } from "@/components/theme-provider";
import type { OAuthProviderId } from "@/server/auth";
import type { PublicParserConfig } from "@/server/parser-config";
import type { StorageRuntimeInfo } from "@/server/storage";

export interface ProviderSummary {
  id: string;
  name: string;
  providerType: "openai" | "anthropic" | "google" | "openai_compatible" | "ollama";
  baseUrl: string | null;
  hasApiKey: boolean;
  maskedApiKey: string;
  isEnabled: boolean;
}

export interface RoleRouteSummary {
  role: "reasoning" | "fast" | "embedding";
  providerConfigId: string;
  modelId: string;
  embeddingDimensions: number | null;
}

interface SettingsClientProps {
  initialProviders: ProviderSummary[];
  initialRoutes: RoleRouteSummary[];
  isAdmin: boolean;
  initialAllowSignup: boolean;
  initialParserConfig: PublicParserConfig;
  storageInfo: StorageRuntimeInfo;
  oauthProviders: OAuthProviderId[];
  initialSsoProviders: OidcProviderPublicInfo[];
  appUrl: string;
}

export function SettingsClient({
  initialProviders,
  initialRoutes,
  isAdmin,
  initialAllowSignup,
  initialParserConfig,
  storageInfo,
  oauthProviders,
  initialSsoProviders,
  appUrl,
}: SettingsClientProps) {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const { theme, setTheme } = useTheme();

  const [providers, setProviders] = useState<ProviderSummary[]>(initialProviders);
  const [name, setName] = useState("");
  const [providerType, setProviderType] =
    useState<ProviderSummary["providerType"]>("openai");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [addingProvider, setAddingProvider] = useState(false);
  const [providerError, setProviderError] = useState<string | null>(null);

  const [testModelById, setTestModelById] = useState<Record<string, string>>({});
  const [testResultById, setTestResultById] = useState<
    Record<string, { ok: boolean; message: string; latencyMs: number }>
  >({});
  const [testingId, setTestingId] = useState<string | null>(null);

  const initialByRole = (role: RoleRouteSummary["role"]) =>
    initialRoutes.find((r) => r.role === role);

  const [routesState, setRoutesState] = useState<
    Record<
      RoleRouteSummary["role"],
      { providerConfigId: string; modelId: string; embeddingDimensions: number }
    >
  >({
    reasoning: {
      providerConfigId: initialByRole("reasoning")?.providerConfigId ?? "",
      modelId: initialByRole("reasoning")?.modelId ?? "",
      embeddingDimensions: 1536,
    },
    fast: {
      providerConfigId: initialByRole("fast")?.providerConfigId ?? "",
      modelId: initialByRole("fast")?.modelId ?? "",
      embeddingDimensions: 1536,
    },
    embedding: {
      providerConfigId: initialByRole("embedding")?.providerConfigId ?? "",
      modelId: initialByRole("embedding")?.modelId ?? "",
      embeddingDimensions: initialByRole("embedding")?.embeddingDimensions ?? 1536,
    },
  });
  const [savingRoutes, setSavingRoutes] = useState(false);
  const [routesMessage, setRoutesMessage] = useState<string | null>(null);

  const [allowSignup, setAllowSignup] = useState(initialAllowSignup);
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [pairingModalOpen, setPairingModalOpen] = useState(false);

  // Advanced Document Parsers (v0.2)
  const [parserCfg, setParserCfg] = useState<PublicParserConfig>(initialParserConfig);
  const [externalApiKeyInput, setExternalApiKeyInput] = useState("");
  const [savingParsers, setSavingParsers] = useState(false);
  const [parserSaveMsg, setParserSaveMsg] = useState<string | null>(null);
  const [testingParser, setTestingParser] = useState(false);
  const [parserTestResult, setParserTestResult] = useState<{
    ok: boolean;
    message: string;
    latencyMs: number;
  } | null>(null);

  // Storage health test (v0.2)
  const [testingStorage, setTestingStorage] = useState(false);
  const [storageTestResult, setStorageTestResult] = useState<{
    ok: boolean;
    message: string;
    latencyMs: number;
  } | null>(null);

  // Enterprise / Campus OIDC SSO (v0.3)
  const [ssoList, setSsoList] = useState<OidcProviderPublicInfo[]>(initialSsoProviders);
  const [ssoName, setSsoName] = useState("");
  const [ssoProviderId, setSsoProviderId] = useState("campus-oidc");
  const [ssoPreset, setSsoPreset] = useState<OidcProviderPreset>("oidc_generic");
  const [ssoIssuerUrl, setSsoIssuerUrl] = useState("");
  const [ssoClientId, setSsoClientId] = useState("");
  const [ssoClientSecret, setSsoClientSecret] = useState("");
  const [ssoScopes, setSsoScopes] = useState("openid profile email");
  const [ssoAllowedDomains, setSsoAllowedDomains] = useState("");
  const [ssoPkce, setSsoPkce] = useState(true);
  const [ssoAutoProvision, setSsoAutoProvision] = useState(true);
  const [savingSso, setSavingSso] = useState(false);
  const [ssoError, setSsoError] = useState<string | null>(null);
  const [testingSso, setTestingSso] = useState(false);
  const [ssoTestResult, setSsoTestResult] = useState<{
    ok: boolean;
    message: string;
    latencyMs: number;
  } | null>(null);

  async function handleTestSsoDiscovery(urlToTest?: string) {
    const target = (urlToTest ?? ssoIssuerUrl).trim();
    if (!target) return;
    setTestingSso(true);
    setSsoTestResult(null);
    try {
      const res = await fetch("/api/settings/sso/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ issuerUrl: target }),
      });
      const data = await res.json();
      if (data.ok && data.document) {
        setSsoTestResult({
          ok: true,
          message: `Issuer verified: ${data.document.issuer}`,
          latencyMs: data.latencyMs ?? 0,
        });
      } else {
        setSsoTestResult({
          ok: false,
          message: data.error ?? "OIDC Discovery failed",
          latencyMs: data.latencyMs ?? 0,
        });
      }
    } finally {
      setTestingSso(false);
    }
  }

  async function handleAddSsoProvider(e: React.FormEvent) {
    e.preventDefault();
    setSsoError(null);
    setSavingSso(true);
    try {
      const res = await fetch("/api/settings/sso", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId: ssoProviderId,
          name: ssoName,
          preset: ssoPreset,
          issuerUrl: ssoIssuerUrl,
          clientId: ssoClientId,
          clientSecret: ssoClientSecret || undefined,
          scopes: ssoScopes,
          allowedDomains: ssoAllowedDomains,
          pkce: ssoPkce,
          autoProvision: ssoAutoProvision,
          isEnabled: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSsoError(data.error ?? "Failed to create OIDC SSO provider");
        return;
      }
      setSsoList(data.providers ?? []);
      setSsoName("");
      setSsoIssuerUrl("");
      setSsoClientId("");
      setSsoClientSecret("");
      setSsoAllowedDomains("");
    } finally {
      setSavingSso(false);
    }
  }

  async function handleToggleSsoProvider(id: string, isEnabled: boolean) {
    const res = await fetch("/api/settings/sso", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, isEnabled }),
    });
    if (res.ok) {
      const data = await res.json();
      setSsoList(data.providers ?? []);
    }
  }

  async function handleDeleteSsoProvider(id: string) {
    const res = await fetch(`/api/settings/sso?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      const data = await res.json();
      setSsoList(data.providers ?? []);
    }
  }

  async function handleAddProvider(e: React.FormEvent) {
    e.preventDefault();
    setProviderError(null);
    setAddingProvider(true);
    try {
      const res = await fetch("/api/settings/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          providerType,
          baseUrl: baseUrl.trim() || undefined,
          apiKey: apiKey.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setProviderError(data.error ?? "Failed to create provider");
        return;
      }
      setProviders((prev) => [data.provider, ...prev]);
      setName("");
      setBaseUrl("");
      setApiKey("");
    } finally {
      setAddingProvider(false);
    }
  }

  async function handleDeleteProvider(id: string) {
    const res = await fetch(`/api/settings/providers?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setProviders((prev) => prev.filter((p) => p.id !== id));
    }
  }

  async function handleTestProvider(id: string) {
    setTestingId(id);
    try {
      const res = await fetch("/api/settings/providers/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId: id,
          modelId: testModelById[id] || undefined,
        }),
      });
      const data = await res.json();
      setTestResultById((prev) => ({
        ...prev,
        [id]: {
          ok: Boolean(data.ok),
          message: data.message ?? (data.ok ? "OK" : "Error"),
          latencyMs: data.latencyMs ?? 0,
        },
      }));
    } finally {
      setTestingId(null);
    }
  }

  async function handleSaveRoutes(e: React.FormEvent) {
    e.preventDefault();
    setSavingRoutes(true);
    setRoutesMessage(null);
    try {
      const payload = (["reasoning", "fast", "embedding"] as const)
        .filter((role) => routesState[role].providerConfigId && routesState[role].modelId.trim())
        .map((role) => ({
          role,
          providerConfigId: routesState[role].providerConfigId,
          modelId: routesState[role].modelId.trim(),
          embeddingDimensions:
            role === "embedding" ? routesState[role].embeddingDimensions : null,
        }));

      const res = await fetch("/api/settings/routes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routes: payload }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRoutesMessage(data.error ?? "Failed to save routes");
        return;
      }
      setRoutesMessage(t("savedSuccess"));
    } finally {
      setSavingRoutes(false);
    }
  }

  async function handleLocaleChange(nextLocale: "en" | "zh-CN") {
    await fetch("/api/locale", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locale: nextLocale }),
    });
    router.refresh();
  }

  async function handleToggleSignup(nextVal: boolean) {
    setSavingAdmin(true);
    setAllowSignup(nextVal);
    try {
      await fetch("/api/settings/system", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowSignup: nextVal }),
      });
    } finally {
      setSavingAdmin(false);
    }
  }

  async function handleSaveParsers(e: React.FormEvent) {
    e.preventDefault();
    setSavingParsers(true);
    setParserSaveMsg(null);
    try {
      const res = await fetch("/api/settings/parsers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultPdfParser: parserCfg.defaultPdfParser,
          externalPreset: parserCfg.externalPreset,
          externalEndpoint: parserCfg.externalEndpoint,
          externalApiKey: externalApiKeyInput.trim() || undefined,
          visionMaxPages: parserCfg.visionMaxPages,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setParserSaveMsg(data.error ?? "Failed to save parser settings");
        return;
      }
      setParserCfg(data.config);
      setExternalApiKeyInput("");
      setParserSaveMsg(t("savedSuccess"));
    } finally {
      setSavingParsers(false);
    }
  }

  async function handleTestExternalParser() {
    if (parserCfg.externalPreset === "none") return;
    setTestingParser(true);
    try {
      const res = await fetch("/api/settings/parsers/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preset: parserCfg.externalPreset,
          endpoint: parserCfg.externalEndpoint,
          apiKey: externalApiKeyInput.trim() || undefined,
        }),
      });
      const data = await res.json();
      setParserTestResult({
        ok: Boolean(data.ok),
        message: data.message ?? (data.ok ? "OK" : "Error"),
        latencyMs: data.latencyMs ?? 0,
      });
    } finally {
      setTestingParser(false);
    }
  }

  async function handleTestStorage() {
    setTestingStorage(true);
    try {
      const res = await fetch("/api/settings/storage/test", { method: "POST" });
      const data = await res.json();
      setStorageTestResult({
        ok: Boolean(data.ok),
        message: data.message ?? (data.ok ? "OK" : "Error"),
        latencyMs: data.latencyMs ?? 0,
      });
    } finally {
      setTestingStorage(false);
    }
  }

  const roleLabels: Record<RoleRouteSummary["role"], string> = {
    reasoning: t("roleReasoning"),
    fast: t("roleFast"),
    embedding: t("roleEmbedding"),
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="type-mono-eyebrow mb-1">SYSTEM CONFIGURATION</div>
        <h1 className="type-heading-lg m-0">{t("title")}</h1>
        <p className="mt-1.5 text-[14px] text-[var(--color-body)]">{t("subtitle")}</p>
      </div>

      {/* 1. AI Providers (BYOK) */}
      <section className="feature-card flex flex-col gap-5">
        <div>
          <div className="type-mono-eyebrow mb-1">PROVIDERS / BYOK</div>
          <h2 className="type-heading-md m-0">{t("providersTitle")}</h2>
          <p className="mt-1 text-[13px] text-[var(--color-body)]">{t("providersDesc")}</p>
        </div>

        <form
          onSubmit={handleAddProvider}
          className="grid grid-cols-1 gap-3 rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4 md:grid-cols-2"
        >
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
              {t("providerName")}
            </label>
            <input
              type="text"
              required
              placeholder="OpenAI / DeepSeek / Local Ollama"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="input"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
              {t("providerType")}
            </label>
            <select
              value={providerType}
              onChange={(e) =>
                setProviderType(e.target.value as ProviderSummary["providerType"])
              }
              className="select"
            >
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
              <option value="google">Google Gemini</option>
              <option value="openai_compatible">OpenAI-Compatible (DeepSeek / OpenRouter)</option>
              <option value="ollama">Ollama (Local)</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
              {t("baseUrl")}
            </label>
            <input
              type="url"
              placeholder={
                providerType === "ollama"
                  ? "http://localhost:11434/v1"
                  : "https://api.example.com/v1"
              }
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="input"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
              {t("apiKey")}
            </label>
            <input
              type="password"
              placeholder={providerType === "ollama" ? "(optional)" : "sk-..."}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="input"
            />
          </div>

          {providerError && (
            <div className="rounded-[6px] bg-[var(--color-error-soft)] px-3 py-2 text-[13px] text-[var(--color-error-deep)] md:col-span-2">
              {providerError}
            </div>
          )}

          <div className="flex justify-end md:col-span-2">
            <button type="submit" disabled={addingProvider} className="btn btn-primary btn-sm">
              <Plus size={14} />
              <span>{t("addProvider")}</span>
            </button>
          </div>
        </form>

        {providers.length === 0 ? (
          <p className="m-0 text-[13px] text-[var(--color-mute)]">{t("noProviders")}</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {providers.map((provider) => {
              const testResult = testResultById[provider.id];
              return (
                <div
                  key={provider.id}
                  className="flex flex-col gap-3 rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-3.5 md:flex-row md:items-center md:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-medium text-[var(--color-ink)]">
                        {provider.name}
                      </span>
                      <span className="badge-mastery" data-status="mastered">
                        {provider.providerType}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-[12px] text-[var(--color-mute)]">
                      {provider.baseUrl && <span className="truncate">{provider.baseUrl}</span>}
                      {provider.maskedApiKey && <span>{provider.maskedApiKey}</span>}
                    </div>
                    {testResult && (
                      <div
                        className={`mt-1.5 flex items-center gap-1.5 font-mono text-[12px] ${
                          testResult.ok
                            ? "text-[var(--color-link)]"
                            : "text-[var(--color-error-deep)]"
                        }`}
                      >
                        {testResult.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                        <span>
                          {testResult.message} ({testResult.latencyMs}ms)
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder={t("testModelPlaceholder")}
                      value={testModelById[provider.id] ?? ""}
                      onChange={(e) =>
                        setTestModelById((prev) => ({
                          ...prev,
                          [provider.id]: e.target.value,
                        }))
                      }
                      className="input !h-[32px] !w-[180px] text-[12px]"
                    />
                    <button
                      type="button"
                      disabled={testingId === provider.id}
                      onClick={() => handleTestProvider(provider.id)}
                      className="btn btn-secondary btn-sm"
                    >
                      <Zap size={13} />
                      <span>
                        {testingId === provider.id ? tCommon("testing") : tCommon("test")}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteProvider(provider.id)}
                      className="btn btn-danger btn-sm !px-2"
                      aria-label={tCommon("delete")}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Role-Based Model Routing */}
      <section className="feature-card flex flex-col gap-4">
        <div>
          <div className="type-mono-eyebrow mb-1">MODEL ROUTING</div>
          <h2 className="type-heading-md m-0">{t("routingTitle")}</h2>
          <p className="mt-1 text-[13px] text-[var(--color-body)]">{t("routingDesc")}</p>
        </div>

        <form onSubmit={handleSaveRoutes} className="flex flex-col gap-3">
          {(["reasoning", "fast", "embedding"] as const).map((role) => (
            <div
              key={role}
              className="grid grid-cols-1 items-end gap-3 rounded-[8px] border border-[var(--color-hairline)] p-3.5 md:grid-cols-12"
            >
              <div className="md:col-span-4">
                <div className="type-mono-eyebrow mb-0.5">{role}</div>
                <div className="text-[13px] font-medium text-[var(--color-ink)]">
                  {roleLabels[role]}
                </div>
              </div>
              <div className="md:col-span-4">
                <label className="mb-1 block text-[11px] font-medium text-[var(--color-mute)]">
                  {t("selectProvider")}
                </label>
                <select
                  value={routesState[role].providerConfigId}
                  onChange={(e) =>
                    setRoutesState((prev) => ({
                      ...prev,
                      [role]: { ...prev[role], providerConfigId: e.target.value },
                    }))
                  }
                  className="select"
                >
                  <option value="">--</option>
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.providerType})
                    </option>
                  ))}
                </select>
              </div>
              <div className={role === "embedding" ? "md:col-span-2" : "md:col-span-4"}>
                <label className="mb-1 block text-[11px] font-medium text-[var(--color-mute)]">
                  {t("modelId")}
                </label>
                <input
                  type="text"
                  placeholder={
                    role === "embedding"
                      ? "text-embedding-3-small"
                      : role === "reasoning"
                        ? "gpt-4o / gemini-2.5-pro"
                        : "gpt-4o-mini / gemini-2.5-flash"
                  }
                  value={routesState[role].modelId}
                  onChange={(e) =>
                    setRoutesState((prev) => ({
                      ...prev,
                      [role]: { ...prev[role], modelId: e.target.value },
                    }))
                  }
                  className="input"
                />
              </div>
              {role === "embedding" && (
                <div className="md:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-[var(--color-mute)]">
                    {t("embeddingDim")}
                  </label>
                  <input
                    type="number"
                    min={64}
                    max={4096}
                    value={routesState.embedding.embeddingDimensions}
                    onChange={(e) =>
                      setRoutesState((prev) => ({
                        ...prev,
                        embedding: {
                          ...prev.embedding,
                          embeddingDimensions: Number(e.target.value) || 1536,
                        },
                      }))
                    }
                    className="input tabular-nums"
                  />
                </div>
              )}
            </div>
          ))}

          <div className="flex items-center justify-between pt-1">
            <span className="font-mono text-[12px] text-[var(--color-link)]">
              {routesMessage ?? ""}
            </span>
            <button type="submit" disabled={savingRoutes} className="btn btn-primary btn-sm">
              {savingRoutes ? tCommon("saving") : t("saveRoutes")}
            </button>
          </div>
        </form>
      </section>

      {/* 3. Appearance & Language */}
      <section className="feature-card flex flex-col gap-4">
        <div>
          <div className="type-mono-eyebrow mb-1">PREFERENCES</div>
          <h2 className="type-heading-md m-0">{t("preferencesTitle")}</h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="text-[14px] font-medium text-[var(--color-ink)]">
            {t("themeLabel")}
          </div>
          <div className="segmented-control">
            <button
              type="button"
              className="segmented-item"
              data-state={theme === "light" ? "active" : "inactive"}
              onClick={() => setTheme("light")}
            >
              {t("themeLight")}
            </button>
            <button
              type="button"
              className="segmented-item"
              data-state={theme === "dark" ? "active" : "inactive"}
              onClick={() => setTheme("dark")}
            >
              {t("themeDark")}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--color-hairline)] pt-4">
          <div className="text-[14px] font-medium text-[var(--color-ink)]">
            {t("languageLabel")}
          </div>
          <div className="segmented-control">
            <button
              type="button"
              className="segmented-item"
              data-state={locale === "zh-CN" ? "active" : "inactive"}
              onClick={() => handleLocaleChange("zh-CN")}
            >
              简体中文
            </button>
            <button
              type="button"
              className="segmented-item"
              data-state={locale === "en" ? "active" : "inactive"}
              onClick={() => handleLocaleChange("en")}
            >
              English
            </button>
          </div>
        </div>
      </section>

      {/* 4. Document Parsers (Vision LLM / Docling / MinerU) */}
      <section className="feature-card flex flex-col gap-4">
        <div>
          <div className="type-mono-eyebrow mb-1">DOCUMENT PARSERS / OCR & LATEX</div>
          <h2 className="type-heading-md m-0">{t("parsersTitle")}</h2>
          <p className="mt-1 text-[13px] text-[var(--color-body)]">{t("parsersDesc")}</p>
        </div>

        <form onSubmit={handleSaveParsers} className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
              {t("defaultPdfParserLabel")}
            </label>
            <select
              disabled={!isAdmin}
              value={parserCfg.defaultPdfParser}
              onChange={(e) =>
                setParserCfg((prev) => ({
                  ...prev,
                  defaultPdfParser: e.target.value as PublicParserConfig["defaultPdfParser"],
                }))
              }
              className="select"
            >
              <option value="auto">Auto (Text PDF → Fallback Vision/External)</option>
              <option value="builtin-pdf">Built-in Text PDF (unpdf)</option>
              <option value="vision-pdf">Multimodal Vision LLM (Scanned PDF + LaTeX)</option>
              <option value="external-http">External HTTP (Docling / MinerU)</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
              {t("visionMaxPagesLabel")}
            </label>
            <input
              type="number"
              min={1}
              max={50}
              disabled={!isAdmin}
              value={parserCfg.visionMaxPages}
              onChange={(e) =>
                setParserCfg((prev) => ({
                  ...prev,
                  visionMaxPages: Math.max(1, Math.min(50, Number(e.target.value) || 20)),
                }))
              }
              className="input tabular-nums"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
              {t("externalPresetLabel")}
            </label>
            <select
              disabled={!isAdmin}
              value={parserCfg.externalPreset}
              onChange={(e) =>
                setParserCfg((prev) => ({
                  ...prev,
                  externalPreset: e.target.value as PublicParserConfig["externalPreset"],
                }))
              }
              className="select"
            >
              <option value="none">None (Built-in / Vision only)</option>
              <option value="docling">Docling Serve (HTTP)</option>
              <option value="mineru">MinerU (HTTP)</option>
              <option value="generic">Generic Markdown/JSON HTTP Parser</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
              {t("externalEndpointLabel")}
            </label>
            <input
              type="url"
              disabled={!isAdmin || parserCfg.externalPreset === "none"}
              placeholder={
                parserCfg.externalPreset === "mineru"
                  ? "http://mineru:8000"
                  : "http://docling:5001"
              }
              value={parserCfg.externalEndpoint}
              onChange={(e) =>
                setParserCfg((prev) => ({ ...prev, externalEndpoint: e.target.value }))
              }
              className="input"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
              {t("externalApiKeyLabel")}
              {parserCfg.maskedExternalApiKey && (
                <span className="ml-2 font-mono text-[11px] text-[var(--color-mute)]">
                  ({parserCfg.maskedExternalApiKey})
                </span>
              )}
            </label>
            <input
              type="password"
              disabled={!isAdmin || parserCfg.externalPreset === "none"}
              placeholder="Bearer token..."
              value={externalApiKeyInput}
              onChange={(e) => setExternalApiKeyInput(e.target.value)}
              className="input"
            />
          </div>

          {parserTestResult && (
            <div
              className={`flex items-center gap-1.5 font-mono text-[12px] md:col-span-2 ${
                parserTestResult.ok
                  ? "text-[var(--color-link)]"
                  : "text-[var(--color-error-deep)]"
              }`}
            >
              {parserTestResult.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
              <span>
                {parserTestResult.message} ({parserTestResult.latencyMs}ms)
              </span>
            </div>
          )}

          {isAdmin && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 md:col-span-2">
              <span className="font-mono text-[12px] text-[var(--color-link)]">
                {parserSaveMsg ?? ""}
              </span>
              <div className="flex items-center gap-2">
                {parserCfg.externalPreset !== "none" && parserCfg.externalEndpoint && (
                  <button
                    type="button"
                    disabled={testingParser}
                    onClick={handleTestExternalParser}
                    className="btn btn-secondary btn-sm"
                  >
                    <Zap size={13} />
                    <span>{testingParser ? tCommon("testing") : tCommon("test")}</span>
                  </button>
                )}
                <button type="submit" disabled={savingParsers} className="btn btn-primary btn-sm">
                  {savingParsers ? tCommon("saving") : t("saveParsers")}
                </button>
              </div>
            </div>
          )}
        </form>
      </section>

      {/* 5. Object Storage & OAuth Status */}
      <section className="feature-card flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="type-mono-eyebrow mb-1">SELF-HOSTING INFRASTRUCTURE</div>
            <h2 className="type-heading-md m-0">{t("storageTitle")}</h2>
            <p className="mt-1 text-[13px] text-[var(--color-body)]">{t("storageDesc")}</p>
          </div>
          {isAdmin && (
            <button
              type="button"
              disabled={testingStorage}
              onClick={handleTestStorage}
              className="btn btn-secondary btn-sm"
            >
              <HardDrive size={13} />
              <span>{testingStorage ? tCommon("testing") : t("testStorage")}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3.5">
            <div className="type-mono-eyebrow mb-1">STORAGE ADAPTER</div>
            <div className="flex items-center gap-2 text-[14px] font-medium text-[var(--color-ink)]">
              <span>{storageInfo.driver === "s3" ? "S3 / R2 / MinIO" : "Local Filesystem"}</span>
              <span
                className="badge-mastery"
                data-status={storageInfo.configured ? "mastered" : "at_risk"}
              >
                {storageInfo.driver.toUpperCase()}
              </span>
            </div>
            <div className="mt-1 truncate font-mono text-[11px] text-[var(--color-mute)]">
              {storageInfo.location}
            </div>
          </div>

          <div className="rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3.5">
            <div className="type-mono-eyebrow mb-1">OAUTH PROVIDERS</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {(["github", "google"] as const).map((provider) => {
                const enabled = oauthProviders.includes(provider);
                return (
                  <span
                    key={provider}
                    className="badge-mastery"
                    data-status={enabled ? "mastered" : "unstarted"}
                  >
                    <span className="mastery-dot" data-status={enabled ? "mastered" : "unstarted"} />
                    <span>
                      {provider === "github" ? "GitHub" : "Google"}:{" "}
                      {enabled ? "Enabled" : "Not configured"}
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        {storageTestResult && (
          <div
            className={`flex items-center gap-1.5 font-mono text-[12px] ${
              storageTestResult.ok
                ? "text-[var(--color-link)]"
                : "text-[var(--color-error-deep)]"
            }`}
          >
            {storageTestResult.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
            <span>
              {storageTestResult.message} ({storageTestResult.latencyMs}ms)
            </span>
          </div>
        )}
      </section>

      {/* 6. Enterprise / Campus OIDC SSO (v0.3) */}
      <section className="feature-card flex flex-col gap-4">
        <div>
          <div className="type-mono-eyebrow mb-1">ENTERPRISE / CAMPUS OIDC SSO</div>
          <h2 className="type-heading-md m-0">{t("ssoTitle")}</h2>
          <p className="mt-1 text-[13px] text-[var(--color-body)]">{t("ssoDesc")}</p>
        </div>

        {ssoList.length === 0 ? (
          <div className="rounded-[8px] border border-dashed border-[var(--color-hairline-strong)] p-4 text-[13px] text-[var(--color-mute)]">
            {t("noSsoProviders")}
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {ssoList.map((sso) => (
              <div
                key={sso.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Building2 size={14} className="text-[var(--color-ink)]" />
                    <span className="text-[14px] font-medium text-[var(--color-ink)]">
                      {sso.name}
                    </span>
                    <span className="badge-mastery" data-status={sso.isEnabled ? "mastered" : "unstarted"}>
                      {sso.preset}
                    </span>
                    <span className="badge-mastery" data-status="practicing">
                      {sso.source.toUpperCase()}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--color-mute)]">
                    <span>ID: {sso.providerId}</span>
                    <span>Callback: {appUrl.replace(/\/$/, "")}/api/auth/callback/{sso.providerId}</span>
                    {sso.allowedDomains.length > 0 && (
                      <span>Domains: {sso.allowedDomains.join(", ")}</span>
                    )}
                  </div>
                </div>
                {isAdmin && sso.source === "db" && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={testingSso}
                      onClick={() => void handleTestSsoDiscovery(sso.discoveryUrl)}
                      className="btn btn-secondary btn-sm"
                    >
                      <Zap size={12} />
                      <span>{tCommon("test")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleSsoProvider(sso.id, !sso.isEnabled)}
                      className="btn btn-secondary btn-sm"
                    >
                      {sso.isEnabled ? "Disable" : "Enable"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSsoProvider(sso.id)}
                      className="btn btn-danger btn-sm !px-2"
                      aria-label="Delete SSO provider"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {isAdmin && (
          <form
            onSubmit={handleAddSsoProvider}
            className="grid grid-cols-1 gap-3 border-t border-[var(--color-hairline)] pt-4 md:grid-cols-2"
          >
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                {t("ssoDisplayName")}
              </label>
              <input
                type="text"
                required
                placeholder="University SSO / Corp Okta"
                value={ssoName}
                onChange={(e) => setSsoName(e.target.value)}
                className="input"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                {t("ssoProviderSlug")}
              </label>
              <input
                type="text"
                required
                placeholder="campus-oidc"
                value={ssoProviderId}
                onChange={(e) => setSsoProviderId(e.target.value)}
                className="input font-mono"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                {t("ssoPreset")}
              </label>
              <select
                value={ssoPreset}
                onChange={(e) => setSsoPreset(e.target.value as OidcProviderPreset)}
                className="select"
              >
                <option value="oidc_generic">Generic OIDC Discovery</option>
                <option value="keycloak">Keycloak</option>
                <option value="microsoft_entra">Microsoft Entra ID (Azure AD)</option>
                <option value="okta">Okta</option>
                <option value="auth0">Auth0</option>
                <option value="authentik">Authentik</option>
                <option value="casdoor">Casdoor</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                {t("ssoIssuerUrl")}
              </label>
              <input
                type="url"
                required
                placeholder="https://sso.university.edu/realms/campus"
                value={ssoIssuerUrl}
                onChange={(e) => setSsoIssuerUrl(e.target.value)}
                className="input"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                Client ID
              </label>
              <input
                type="text"
                required
                value={ssoClientId}
                onChange={(e) => setSsoClientId(e.target.value)}
                className="input font-mono"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                Client Secret
              </label>
              <input
                type="password"
                placeholder="Encrypted with AES-256-GCM"
                value={ssoClientSecret}
                onChange={(e) => setSsoClientSecret(e.target.value)}
                className="input"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                Scopes
              </label>
              <input
                type="text"
                value={ssoScopes}
                onChange={(e) => setSsoScopes(e.target.value)}
                className="input font-mono"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-body)]">
                {t("ssoAllowedDomains")}
              </label>
              <input
                type="text"
                placeholder="university.edu, cs.university.edu"
                value={ssoAllowedDomains}
                onChange={(e) => setSsoAllowedDomains(e.target.value)}
                className="input font-mono"
              />
            </div>

            <div className="flex flex-wrap items-center gap-5 md:col-span-2">
              <label className="flex items-center gap-2 text-[13px] text-[var(--color-body)]">
                <input
                  type="checkbox"
                  checked={ssoPkce}
                  onChange={(e) => setSsoPkce(e.target.checked)}
                  className="h-4 w-4 accent-[var(--color-primary)]"
                />
                <span>PKCE (S256)</span>
              </label>
              <label className="flex items-center gap-2 text-[13px] text-[var(--color-body)]">
                <input
                  type="checkbox"
                  checked={ssoAutoProvision}
                  onChange={(e) => setSsoAutoProvision(e.target.checked)}
                  className="h-4 w-4 accent-[var(--color-primary)]"
                />
                <span>{t("ssoAutoProvision")}</span>
              </label>
            </div>

            {ssoError && (
              <div className="rounded-[6px] bg-[var(--color-error-soft)] px-3 py-2 text-[13px] text-[var(--color-error-deep)] md:col-span-2">
                {ssoError}
              </div>
            )}

            {ssoTestResult && (
              <div
                className={`flex items-center gap-1.5 font-mono text-[12px] md:col-span-2 ${
                  ssoTestResult.ok
                    ? "text-[var(--color-link)]"
                    : "text-[var(--color-error-deep)]"
                }`}
              >
                {ssoTestResult.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                <span>
                  {ssoTestResult.message} ({ssoTestResult.latencyMs}ms)
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 md:col-span-2">
              <button
                type="button"
                disabled={testingSso || !ssoIssuerUrl.trim()}
                onClick={() => void handleTestSsoDiscovery()}
                className="btn btn-secondary btn-sm"
              >
                <Zap size={13} />
                <span>{testingSso ? tCommon("testing") : t("ssoTestDiscovery")}</span>
              </button>
              <button type="submit" disabled={savingSso} className="btn btn-primary btn-sm">
                <Plus size={14} />
                <span>{savingSso ? tCommon("saving") : t("ssoAddProvider")}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 6.5. Desktop & Mobile Client Pairing */}
      <section className="feature-card flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="type-mono-eyebrow mb-1">MULTI-CLIENT</div>
          <h2 className="type-heading-md m-0">{t("clientsTitle")}</h2>
          <p className="mt-1 text-[13px] text-[var(--color-body)]">{t("clientsDesc")}</p>
        </div>
        <button
          type="button"
          onClick={() => setPairingModalOpen(true)}
          className="btn btn-primary btn-sm"
        >
          <QrCode size={14} />
          <span>{t("connectClient")}</span>
        </button>
      </section>

      {/* 7. Admin Self-Hosting Access Control */}
      {isAdmin && (
        <section className="feature-card flex items-center justify-between gap-4">
          <div>
            <div className="type-mono-eyebrow mb-1">ADMIN ACCESS</div>
            <h2 className="type-heading-md m-0">{t("adminTitle")}</h2>
            <p className="mt-1 text-[13px] text-[var(--color-body)]">
              {t("allowSignupLabel")} — {t("allowSignupDesc")}
            </p>
          </div>
          <label className="flex items-center gap-2 text-[13px] font-medium text-[var(--color-ink)]">
            <input
              type="checkbox"
              checked={allowSignup}
              disabled={savingAdmin}
              onChange={(e) => handleToggleSignup(e.target.checked)}
              className="h-4 w-4 accent-[var(--color-primary)]"
            />
          </label>
        </section>
      )}
      <ClientPairingModal open={pairingModalOpen} onClose={() => setPairingModalOpen(false)} />
    </div>
  );
}
