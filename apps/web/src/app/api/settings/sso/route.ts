import {
  buildOidcDiscoveryUrl,
  normalizeAllowedDomains,
  parseOidcScopes,
  sanitizeOidcProviderId,
} from "@evalia/core";
import { db, encryptSecret, ssoProviders } from "@evalia/db";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser, invalidateAuthInstance } from "@/server/auth";
import { listPublicOidcProviders } from "@/server/oidc";

const createSsoSchema = z.object({
  providerId: z.string().trim().min(2).max(48),
  name: z.string().trim().min(1).max(80),
  preset: z
    .enum([
      "oidc_generic",
      "keycloak",
      "microsoft_entra",
      "okta",
      "auth0",
      "authentik",
      "casdoor",
    ])
    .default("oidc_generic"),
  issuerUrl: z.string().trim().url(),
  discoveryUrl: z.string().trim().url().optional().or(z.literal("")),
  clientId: z.string().trim().min(1).max(240),
  clientSecret: z.string().trim().max(500).optional(),
  scopes: z.string().trim().max(300).optional(),
  allowedDomains: z.union([z.string(), z.array(z.string())]).optional(),
  pkce: z.boolean().default(true),
  autoProvision: z.boolean().default(true),
  isEnabled: z.boolean().default(true),
});

const patchSsoSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(80).optional(),
  issuerUrl: z.string().trim().url().optional(),
  discoveryUrl: z.string().trim().url().optional().or(z.literal("")),
  clientId: z.string().trim().min(1).max(240).optional(),
  clientSecret: z.string().trim().max(500).optional(),
  scopes: z.string().trim().max(300).optional(),
  allowedDomains: z.union([z.string(), z.array(z.string())]).optional(),
  pkce: z.boolean().optional(),
  autoProvision: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const providers = await listPublicOidcProviders();
  return NextResponse.json({ providers });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "admin") {
    return NextResponse.json({ error: "Admin privileges required" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createSsoSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid OIDC SSO configuration", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const providerId = sanitizeOidcProviderId(parsed.data.providerId);
    const discoveryUrl = buildOidcDiscoveryUrl(
      parsed.data.discoveryUrl?.trim() || parsed.data.issuerUrl,
    );
    const scopes = parseOidcScopes(parsed.data.scopes).join(" ");
    const allowedDomains = normalizeAllowedDomains(parsed.data.allowedDomains);
    const clientSecretEncrypted = parsed.data.clientSecret?.trim()
      ? encryptSecret(parsed.data.clientSecret.trim())
      : null;

    const [created] = await db
      .insert(ssoProviders)
      .values({
        providerId,
        name: parsed.data.name,
        preset: parsed.data.preset,
        issuerUrl: parsed.data.issuerUrl.trim(),
        discoveryUrl,
        clientId: parsed.data.clientId,
        clientSecretEncrypted,
        scopes,
        allowedDomains,
        pkce: parsed.data.pkce,
        autoProvision: parsed.data.autoProvision,
        isEnabled: parsed.data.isEnabled,
      })
      .returning();

    invalidateAuthInstance();

    const providers = await listPublicOidcProviders();
    return NextResponse.json({ ok: true, id: created?.id, providers }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save OIDC SSO provider";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "admin") {
    return NextResponse.json({ error: "Admin privileges required" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = patchSsoSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.clientId !== undefined) updates.clientId = parsed.data.clientId;
  if (parsed.data.pkce !== undefined) updates.pkce = parsed.data.pkce;
  if (parsed.data.autoProvision !== undefined) updates.autoProvision = parsed.data.autoProvision;
  if (parsed.data.isEnabled !== undefined) updates.isEnabled = parsed.data.isEnabled;
  if (parsed.data.scopes !== undefined) {
    updates.scopes = parseOidcScopes(parsed.data.scopes).join(" ");
  }
  if (parsed.data.allowedDomains !== undefined) {
    updates.allowedDomains = normalizeAllowedDomains(parsed.data.allowedDomains);
  }
  if (parsed.data.issuerUrl !== undefined) {
    updates.issuerUrl = parsed.data.issuerUrl.trim();
    updates.discoveryUrl = buildOidcDiscoveryUrl(
      parsed.data.discoveryUrl?.trim() || parsed.data.issuerUrl,
    );
  } else if (parsed.data.discoveryUrl) {
    updates.discoveryUrl = buildOidcDiscoveryUrl(parsed.data.discoveryUrl);
  }
  if (parsed.data.clientSecret && parsed.data.clientSecret.trim()) {
    updates.clientSecretEncrypted = encryptSecret(parsed.data.clientSecret.trim());
  }

  await db.update(ssoProviders).set(updates).where(eq(ssoProviders.id, parsed.data.id));
  invalidateAuthInstance();

  const providers = await listPublicOidcProviders();
  return NextResponse.json({ ok: true, providers });
}

export async function DELETE(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "admin") {
    return NextResponse.json({ error: "Admin privileges required" }, { status: 403 });
  }

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  await db.delete(ssoProviders).where(eq(ssoProviders.id, id));
  invalidateAuthInstance();

  const providers = await listPublicOidcProviders();
  return NextResponse.json({ ok: true, providers });
}
