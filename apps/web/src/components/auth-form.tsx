"use client";

import { Building2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { LogoMark } from "@/components/logo-mark";
import { authClient } from "@/lib/auth-client";
import type { OAuthProviderId } from "@/server/auth";
import type { SsoLoginButtonInfo } from "@/server/oidc";

interface AuthFormProps {
  mode: "login" | "register";
  signupAllowed: boolean;
  oauthProviders?: OAuthProviderId[];
  ssoProviders?: SsoLoginButtonInfo[];
}

function GitHubIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export function AuthForm({
  mode,
  signupAllowed,
  oauthProviders = [],
  ssoProviders = [],
}: AuthFormProps) {
  const t = useTranslations("auth");
  const tCommon = useTranslations("common");
  const router = useRouter();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<string | null>(null);

  async function handleOAuthSignIn(provider: string) {
    setError(null);
    setOauthLoading(provider);

    // When embedded inside the Evalia Tauri desktop app, route OAuth/OIDC through
    // the system default browser so providers like Google never block WebView sign-in.
    const desktopBridge =
      typeof window !== "undefined"
        ? (
            window as unknown as {
              __EVALIA_DESKTOP__?: { startOAuth?: (providerId: string) => void };
            }
          ).__EVALIA_DESKTOP__
        : undefined;
    if (desktopBridge?.startOAuth) {
      try {
        desktopBridge.startOAuth(provider);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Desktop OAuth launch failed");
        setOauthLoading(null);
      }
      return;
    }

    try {
      const res = await authClient.signIn.social({
        provider,
        callbackURL: "/",
      });
      if (res?.error) {
        setError(res.error.message ?? `Sign-in with ${provider} failed`);
        setOauthLoading(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "OAuth / SSO sign-in failed");
      setOauthLoading(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (mode === "register") {
        const res = await authClient.signUp.email({
          name: name.trim(),
          email: email.trim(),
          password,
        });
        if (res.error) {
          setError(res.error.message ?? "Registration failed");
          return;
        }
      } else {
        const res = await authClient.signIn.email({
          email: email.trim(),
          password,
        });
        if (res.error) {
          setError(res.error.message ?? "Invalid email or password");
          return;
        }
      }

      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication error");
    } finally {
      setSubmitting(false);
    }
  }

  const canShowOAuth =
    (oauthProviders.length > 0 || ssoProviders.length > 0) && (mode === "login" || signupAllowed);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--color-canvas)] px-4">
      <div className="feature-card-elevated w-full max-w-[420px] p-8">
        <div className="mb-6">
          <div className="mb-4 flex items-center gap-2">
            <LogoMark size={24} />
            <span className="type-mono-eyebrow">{tCommon("appName")}</span>
          </div>
          <h1 className="type-heading-md m-0">
            {mode === "login" ? t("loginTitle") : t("registerTitle")}
          </h1>
          <p className="mt-1.5 text-[14px] text-[var(--color-body)]">
            {mode === "login" ? t("loginSubtitle") : t("registerSubtitle")}
          </p>
        </div>

        {canShowOAuth && (
          <div className="mb-5 flex flex-col gap-2.5">
            {oauthProviders.includes("github") && (
              <button
                type="button"
                disabled={Boolean(oauthLoading) || submitting}
                onClick={() => handleOAuthSignIn("github")}
                className="btn btn-secondary w-full"
              >
                <GitHubIcon />
                <span>
                  {oauthLoading === "github" ? tCommon("loading") : t("continueWithGitHub")}
                </span>
              </button>
            )}
            {oauthProviders.includes("google") && (
              <button
                type="button"
                disabled={Boolean(oauthLoading) || submitting}
                onClick={() => handleOAuthSignIn("google")}
                className="btn btn-secondary w-full"
              >
                <GoogleIcon />
                <span>
                  {oauthLoading === "google" ? tCommon("loading") : t("continueWithGoogle")}
                </span>
              </button>
            )}
            {ssoProviders.map((sso) => (
              <button
                key={sso.providerId}
                type="button"
                disabled={Boolean(oauthLoading) || submitting}
                onClick={() => handleOAuthSignIn(sso.providerId)}
                className="btn btn-secondary w-full"
              >
                <Building2 size={15} />
                <span>
                  {oauthLoading === sso.providerId
                    ? tCommon("loading")
                    : `${t("continueWithSso")} · ${sso.name}`}
                </span>
              </button>
            ))}
            <div className="my-1 flex items-center gap-3">
              <span className="h-px flex-1 bg-[var(--color-hairline)]" />
              <span className="type-mono-eyebrow !text-[11px]">{t("orEmail")}</span>
              <span className="h-px flex-1 bg-[var(--color-hairline)]" />
            </div>
          </div>
        )}

        {mode === "register" && !signupAllowed ? (
          <div className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-hairline-soft)] p-4 text-[13px] text-[var(--color-body)]">
            {t("signupDisabled")}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {mode === "register" && (
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink)]">
                  {t("name")}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="input"
                  autoComplete="name"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink)]">
                {t("email")}
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input"
                autoComplete="email"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-[var(--color-ink)]">
                {t("password")}
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
              />
            </div>

            {error && (
              <div className="rounded-[6px] bg-[var(--color-error-soft)] px-3 py-2 text-[13px] text-[var(--color-error-deep)]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || Boolean(oauthLoading)}
              className="btn btn-primary mt-1 w-full"
            >
              {submitting
                ? tCommon("loading")
                : mode === "login"
                  ? t("signIn")
                  : t("createAccount")}
            </button>
          </form>
        )}

        <div className="mt-5 border-t border-[var(--color-hairline)] pt-4 text-center text-[13px] text-[var(--color-body)]">
          {mode === "login" ? (
            <>
              {t("noAccount")}{" "}
              <Link
                href="/register"
                className="font-medium text-[var(--color-link)] no-underline hover:underline"
              >
                {t("createAccount")}
              </Link>
            </>
          ) : (
            <>
              {t("haveAccount")}{" "}
              <Link
                href="/login"
                className="font-medium text-[var(--color-link)] no-underline hover:underline"
              >
                {t("signIn")}
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
