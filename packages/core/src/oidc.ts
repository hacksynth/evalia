export type OidcProviderPreset =
  | "oidc_generic"
  | "keycloak"
  | "microsoft_entra"
  | "okta"
  | "auth0"
  | "authentik"
  | "casdoor";

export interface OidcProviderPublicInfo {
  id: string;
  providerId: string;
  name: string;
  preset: OidcProviderPreset;
  issuerUrl: string;
  discoveryUrl: string;
  clientId: string;
  hasClientSecret: boolean;
  maskedClientSecret: string;
  scopes: string[];
  allowedDomains: string[];
  pkce: boolean;
  autoProvision: boolean;
  isEnabled: boolean;
  source: "env" | "db";
}

export interface OidcDiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  jwks_uri?: string;
  end_session_endpoint?: string;
  scopes_supported?: string[];
  response_types_supported?: string[];
}

/**
 * Normalizes an OIDC issuer URL or discovery URL to the standard
 * `/.well-known/openid-configuration` discovery endpoint.
 */
export function buildOidcDiscoveryUrl(issuerOrDiscoveryUrl: string): string {
  const trimmed = issuerOrDiscoveryUrl.trim();
  if (!trimmed) {
    throw new Error("OIDC Issuer or Discovery URL is required");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid OIDC URL format");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("OIDC URL must use http:// or https://");
  }

  if (parsed.pathname.endsWith("/.well-known/openid-configuration")) {
    return parsed.toString();
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  parsed.pathname = `${normalizedPath}/.well-known/openid-configuration`;
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}

/**
 * Parses space- or comma-separated scopes and ensures `openid` is always present.
 */
export function parseOidcScopes(raw?: string | string[] | null): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[\s,]+/)
      : [];
  const cleaned = list.map((s) => s.trim()).filter(Boolean);
  if (cleaned.length === 0) {
    return ["openid", "profile", "email"];
  }
  if (!cleaned.includes("openid")) {
    cleaned.unshift("openid");
  }
  return Array.from(new Set(cleaned));
}

/**
 * Normalizes a list of allowed email domains (e.g. `university.edu`, `@corp.com`).
 */
export function normalizeAllowedDomains(raw?: string | string[] | null): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[\s,;]+/)
      : [];
  return Array.from(
    new Set(
      list
        .map((d) => d.trim().toLowerCase().replace(/^@+/, ""))
        .filter((d) => d.length > 0 && d.includes(".")),
    ),
  );
}

/**
 * Checks whether an email address satisfies an optional domain allowlist.
 * Empty allowlist permits any domain.
 */
export function isEmailDomainAllowed(email: string, allowedDomains: string[]): boolean {
  const normalizedDomains = normalizeAllowedDomains(allowedDomains);
  if (normalizedDomains.length === 0) return true;

  const atIdx = email.lastIndexOf("@");
  if (atIdx < 1) return false;
  const domain = email.slice(atIdx + 1).trim().toLowerCase();
  if (!domain) return false;

  return normalizedDomains.some(
    (allowed) => domain === allowed || domain.endsWith(`.${allowed}`),
  );
}

/**
 * Validates that a fetched JSON payload is a compliant OIDC Discovery Document.
 */
export function validateOidcDiscoveryDocument(doc: unknown): OidcDiscoveryDocument {
  if (!doc || typeof doc !== "object") {
    throw new Error("Discovery response is not a JSON object");
  }
  const obj = doc as Record<string, unknown>;
  const issuer = typeof obj.issuer === "string" ? obj.issuer.trim() : "";
  const authz = typeof obj.authorization_endpoint === "string" ? obj.authorization_endpoint.trim() : "";
  const token = typeof obj.token_endpoint === "string" ? obj.token_endpoint.trim() : "";

  if (!issuer || !authz || !token) {
    throw new Error(
      "OIDC discovery document is missing required fields (issuer, authorization_endpoint, token_endpoint)",
    );
  }

  return {
    issuer,
    authorization_endpoint: authz,
    token_endpoint: token,
    userinfo_endpoint: typeof obj.userinfo_endpoint === "string" ? obj.userinfo_endpoint : undefined,
    jwks_uri: typeof obj.jwks_uri === "string" ? obj.jwks_uri : undefined,
    end_session_endpoint:
      typeof obj.end_session_endpoint === "string" ? obj.end_session_endpoint : undefined,
    scopes_supported: Array.isArray(obj.scopes_supported)
      ? obj.scopes_supported.filter((s): s is string => typeof s === "string")
      : undefined,
    response_types_supported: Array.isArray(obj.response_types_supported)
      ? obj.response_types_supported.filter((s): s is string => typeof s === "string")
      : undefined,
  };
}

/**
 * Sanitizes a user-supplied OIDC providerId slug for safe use in callback URLs.
 */
export function sanitizeOidcProviderId(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  if (!slug || slug === "github" || slug === "google") {
    throw new Error("Provider ID must be a unique non-empty slug (not 'github' or 'google')");
  }
  return slug;
}

/**
 * Parses env-var configured OIDC SSO provider (`EVALIA_OIDC_*`) if present.
 */
export function parseEnvOidcProvider(env: Record<string, string | undefined>): {
  providerId: string;
  name: string;
  preset: OidcProviderPreset;
  issuerUrl: string;
  discoveryUrl: string;
  clientId: string;
  clientSecret: string;
  scopes: string[];
  allowedDomains: string[];
  pkce: boolean;
} | null {
  const clientId = env.EVALIA_OIDC_CLIENT_ID?.trim();
  const issuerOrDiscovery =
    env.EVALIA_OIDC_DISCOVERY_URL?.trim() || env.EVALIA_OIDC_ISSUER?.trim();

  if (!clientId || !issuerOrDiscovery) {
    return null;
  }

  if (env.EVALIA_OIDC_ENABLED === "false") {
    return null;
  }

  const discoveryUrl = buildOidcDiscoveryUrl(issuerOrDiscovery);
  const issuerUrl =
    env.EVALIA_OIDC_ISSUER?.trim() ||
    discoveryUrl.replace(/\/\.well-known\/openid-configuration$/, "");
  const providerId = sanitizeOidcProviderId(env.EVALIA_OIDC_PROVIDER_ID?.trim() || "enterprise-oidc");
  const presetRaw = env.EVALIA_OIDC_PRESET?.trim() as OidcProviderPreset | undefined;
  const validPresets: OidcProviderPreset[] = [
    "oidc_generic",
    "keycloak",
    "microsoft_entra",
    "okta",
    "auth0",
    "authentik",
    "casdoor",
  ];
  const preset = presetRaw && validPresets.includes(presetRaw) ? presetRaw : "oidc_generic";

  return {
    providerId,
    name: env.EVALIA_OIDC_NAME?.trim() || "Enterprise / Campus SSO",
    preset,
    issuerUrl,
    discoveryUrl,
    clientId,
    clientSecret: env.EVALIA_OIDC_CLIENT_SECRET?.trim() || "",
    scopes: parseOidcScopes(env.EVALIA_OIDC_SCOPES),
    allowedDomains: normalizeAllowedDomains(env.EVALIA_OIDC_ALLOWED_DOMAINS),
    pkce: env.EVALIA_OIDC_PKCE !== "false",
  };
}
