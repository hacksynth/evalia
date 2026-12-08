"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

interface AuthFormProps {
  mode: "login" | "register";
  signupAllowed: boolean;
}

export function AuthForm({ mode, signupAllowed }: AuthFormProps) {
  const t = useTranslations("auth");
  const tCommon = useTranslations("common");
  const router = useRouter();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--color-canvas)] px-4">
      <div className="feature-card-elevated w-full max-w-[420px] p-8">
        <div className="mb-6">
          <div className="mb-4 flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-[6px] bg-[var(--color-primary)] font-mono text-[12px] font-semibold text-[var(--color-on-primary)]">
              ▲
            </span>
            <span className="type-mono-eyebrow">{tCommon("appName")}</span>
          </div>
          <h1 className="type-heading-md m-0">
            {mode === "login" ? t("loginTitle") : t("registerTitle")}
          </h1>
          <p className="mt-1.5 text-[14px] text-[var(--color-body)]">
            {mode === "login" ? t("loginSubtitle") : t("registerSubtitle")}
          </p>
        </div>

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
              disabled={submitting}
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
