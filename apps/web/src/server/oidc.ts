import {
  buildOidcDiscoveryUrl,
  normalizeAllowedDomains,
  type OidcDiscoveryDocument,
  type OidcProviderPreset,
  type OidcProviderPublicInfo,
  parseEnvOidcProvider,
  parseOidcScopes,
  validateOidcDiscoveryDocument,
} from "@evalia/core";
import { db, decryptSecret, maskApiKey, ssoProviders } from "@evalia/db";
import { asc, eq } from "drizzle-orm";

export interface RuntimeOidcProviderConfig {
  id: string;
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
  autoProvision: boolean;
  source: "env" | "db";
}

export interface SsoLoginButtonInfo {
  providerId: string;
  name: string;
  preset: OidcProviderPreset;
}

/**
 * Loads all active OIDC SSO providers (env-configured + DB admin-configured)
 * with decrypted secrets for Better Auth genericOAuth registration.
 */
export async function listRuntimeOidcProviders(): Promise<RuntimeOidcProviderConfig[]> {
  const result: RuntimeOidcProviderConfig[] = [];
  const seenProviderIds = new Set<string>();

  try {
    const envCfg = parseEnvOidcProvider(process.env);
    if (envCfg) {
      seenProviderIds.add(envCfg.providerId);
      result.push({
        id: `env:${envCfg.providerId}`,
        providerId: envCfg.providerId,
        name: envCfg.name,
        preset: envCfg.preset,
        issuerUrl: envCfg.issuerUrl,
        discoveryUrl: envCfg.discoveryUrl,
        clientId: envCfg.clientId,
        clientSecret: envCfg.clientSecret,
        scopes: envCfg.scopes,
        allowedDomains: envCfg.allowedDomains,
        pkce: envCfg.pkce,
        autoProvision: true,
        source: "env",
      });
    }
  } catch {
    // Ignore malformed optional env OIDC config
  }

  try {
    const rows = await db
      .select()
      .from(ssoProviders)
      .where(eq(ssoProviders.isEnabled, true))
      .orderBy(asc(ssoProviders.createdAt));

    for (const row of rows) {
      if (seenProviderIds.has(row.providerId)) continue;
      let secret = "";
      if (row.clientSecretEncrypted) {
        try {
          secret = decryptSecret(row.clientSecretEncrypted);
        } catch {
          secret = "";
        }
      }
      seenProviderIds.add(row.providerId);
      result.push({
        id: row.id,
        providerId: row.providerId,
        name: row.name,
        preset: row.preset,
        issuerUrl: row.issuerUrl,
        discoveryUrl: row.discoveryUrl,
        clientId: row.clientId,
        clientSecret: secret,
        scopes: parseOidcScopes(row.scopes),
        allowedDomains: normalizeAllowedDomains(row.allowedDomains),
        pkce: row.pkce,
        autoProvision: row.autoProvision,
        source: "db",
      });
    }
  } catch {
    // Graceful fallback before migrations are applied
  }

  return result;
}

/**
 * Lists all OIDC providers (enabled + disabled) with masked secrets for Settings UI.
 */
export async function listPublicOidcProviders(): Promise<OidcProviderPublicInfo[]> {
  const list: OidcProviderPublicInfo[] = [];

  try {
    const envCfg = parseEnvOidcProvider(process.env);
    if (envCfg) {
      list.push({
        id: `env:${envCfg.providerId}`,
        providerId: envCfg.providerId,
        name: envCfg.name,
        preset: envCfg.preset,
        issuerUrl: envCfg.issuerUrl,
        discoveryUrl: envCfg.discoveryUrl,
        clientId: envCfg.clientId,
        hasClientSecret: Boolean(envCfg.clientSecret),
        maskedClientSecret: envCfg.clientSecret ? maskApiKey(envCfg.clientSecret) : "",
        scopes: envCfg.scopes,
        allowedDomains: envCfg.allowedDomains,
        pkce: envCfg.pkce,
        autoProvision: true,
        isEnabled: true,
        source: "env",
      });
    }
  } catch {
    // ignore
  }

  try {
    const rows = await db.select().from(ssoProviders).orderBy(asc(ssoProviders.createdAt));
    for (const row of rows) {
      let masked = "";
      if (row.clientSecretEncrypted) {
        try {
          masked = maskApiKey(decryptSecret(row.clientSecretEncrypted));
        } catch {
          masked = "••••••••";
        }
      }
      list.push({
        id: row.id,
        providerId: row.providerId,
        name: row.name,
        preset: row.preset,
        issuerUrl: row.issuerUrl,
        discoveryUrl: row.discoveryUrl,
        clientId: row.clientId,
        hasClientSecret: Boolean(row.clientSecretEncrypted),
        maskedClientSecret: masked,
        scopes: parseOidcScopes(row.scopes),
        allowedDomains: normalizeAllowedDomains(row.allowedDomains),
        pkce: row.pkce,
        autoProvision: row.autoProvision,
        isEnabled: row.isEnabled,
        source: "db",
      });
    }
  } catch {
    // Graceful fallback before initial migration
  }

  return list;
}

/**
 * Public button metadata displayed on /login and /register.
 */
export async function getEnabledSsoLoginButtons(): Promise<SsoLoginButtonInfo[]> {
  const active = await listRuntimeOidcProviders();
  return active.map((p) => ({
    providerId: p.providerId,
    name: p.name,
    preset: p.preset,
  }));
}

/**
 * Fetches and validates an OIDC Discovery Document from an issuer or discovery URL.
 */
export async function testOidcDiscoveryEndpoint(issuerOrDiscoveryUrl: string): Promise<{
  ok: boolean;
  discoveryUrl: string;
  latencyMs: number;
  document?: OidcDiscoveryDocument;
  error?: string;
}> {
  const started = Date.now();
  let discoveryUrl: string;
  try {
    discoveryUrl = buildOidcDiscoveryUrl(issuerOrDiscoveryUrl);
  } catch (err) {
    return {
      ok: false,
      discoveryUrl: issuerOrDiscoveryUrl,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : "Invalid OIDC URL",
    };
  }

  try {
    const res = await fetch(discoveryUrl, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        ok: false,
        discoveryUrl,
        latencyMs: Date.now() - started,
        error: `HTTP ${res.status} fetching OIDC discovery document`,
      };
    }

    const json = await res.json();
    const document = validateOidcDiscoveryDocument(json);
    return {
      ok: true,
      discoveryUrl,
      latencyMs: Date.now() - started,
      document,
    };
  } catch (err) {
    return {
      ok: false,
      discoveryUrl,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : "Failed to reach OIDC discovery endpoint",
    };
  }
}
