"use client";

import { CheckCircle2, Plus, Trash2, XCircle, Zap } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useTheme } from "@/components/theme-provider";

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
}

export function SettingsClient({
  initialProviders,
  initialRoutes,
  isAdmin,
  initialAllowSignup,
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

      {/* 4. Admin Self-Hosting Access Control */}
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
    </div>
  );
}
