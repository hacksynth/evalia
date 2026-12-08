/**
 * Startup security checks for production deployments.
 */

const KNOWN_PLACEHOLDER_SECRETS = new Set([
  "replace-with-32-plus-char-random-secret-key",
  "replace-with-strong-encryption-secret",
  "evalia-dev-secret-change-in-production-32chars",
  "changeme",
  "secret",
]);

export const MIN_SECRET_LENGTH = 32;

export interface SecretIssue {
  variable: string;
  problem: "missing" | "placeholder" | "too_short";
}

function checkSecret(variable: string, value: string | undefined): SecretIssue | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return { variable, problem: "missing" };
  if (KNOWN_PLACEHOLDER_SECRETS.has(trimmed) || trimmed.startsWith("replace-with-")) {
    return { variable, problem: "placeholder" };
  }
  if (trimmed.length < MIN_SECRET_LENGTH) return { variable, problem: "too_short" };
  return null;
}

/**
 * Returns every insecure secret in the given environment.
 * BETTER_AUTH_SECRET signs sessions; EVALIA_ENCRYPTION_KEY encrypts stored BYOK API keys.
 */
export function findInsecureSecrets(env: Record<string, string | undefined>): SecretIssue[] {
  return [
    checkSecret("BETTER_AUTH_SECRET", env.BETTER_AUTH_SECRET),
    checkSecret("EVALIA_ENCRYPTION_KEY", env.EVALIA_ENCRYPTION_KEY),
  ].filter((issue): issue is SecretIssue => issue !== null);
}

export function describeSecretIssues(issues: SecretIssue[]): string {
  const lines = issues.map((issue) => {
    const reason =
      issue.problem === "missing"
        ? "is not set"
        : issue.problem === "placeholder"
          ? "still uses the example placeholder value"
          : `is shorter than ${MIN_SECRET_LENGTH} characters`;
    return `  - ${issue.variable} ${reason}`;
  });
  return [
    "Refusing to start: insecure secrets detected.",
    ...lines,
    "Generate strong values with `openssl rand -hex 32` and set them in .env.",
    "To bypass this check for a throwaway local trial only, set EVALIA_ALLOW_INSECURE_SECRETS=true.",
  ].join("\n");
}

/** Returns true when an email verification claim from an IdP is explicitly true. */
export function isEmailVerifiedClaim(value: unknown): boolean {
  return value === true || value === "true";
}

/** Case-insensitive match of an email against a comma-separated admin allowlist. */
export function isBootstrapAdminEmail(email: string | undefined | null, adminEmails: string | undefined): boolean {
  if (!email || !adminEmails?.trim()) return false;
  const target = email.trim().toLowerCase();
  return adminEmails
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(target);
}
