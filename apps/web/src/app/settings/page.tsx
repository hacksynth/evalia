import { aiProviderConfigs, aiRoleRoutes, db, decryptSecret, maskApiKey } from "@evalia/db";
import { desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import {
  type ProviderSummary,
  type RoleRouteSummary,
  SettingsClient,
} from "@/components/settings-client";
import {
  getCurrentUser,
  getEnabledOAuthProviders,
  isSignupAllowed,
} from "@/server/auth";
import { listPublicOidcProviders } from "@/server/oidc";
import { getPublicParserConfig } from "@/server/parser-config";
import { getStorageRuntimeInfo } from "@/server/storage";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  let initialProviders: ProviderSummary[] = [];
  let initialRoutes: RoleRouteSummary[] = [];
  const allowSignup = await isSignupAllowed();
  const parserConfig = await getPublicParserConfig();
  const storageInfo = getStorageRuntimeInfo();
  const oauthProviders = getEnabledOAuthProviders();
  const initialSsoProviders = await listPublicOidcProviders();
  const appUrl =
    process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  try {
    const rows = await db
      .select()
      .from(aiProviderConfigs)
      .where(eq(aiProviderConfigs.userId, user.id))
      .orderBy(desc(aiProviderConfigs.createdAt));

    initialProviders = rows.map((row) => {
      let masked = "";
      if (row.apiKeyEncrypted) {
        try {
          masked = maskApiKey(decryptSecret(row.apiKeyEncrypted));
        } catch {
          masked = "••••••••";
        }
      }
      return {
        id: row.id,
        name: row.name,
        providerType: row.providerType,
        baseUrl: row.baseUrl,
        hasApiKey: Boolean(row.apiKeyEncrypted),
        maskedApiKey: masked,
        isEnabled: row.isEnabled,
      };
    });

    const routeRows = await db
      .select()
      .from(aiRoleRoutes)
      .where(eq(aiRoleRoutes.userId, user.id));

    initialRoutes = routeRows.map((r) => ({
      role: r.role,
      providerConfigId: r.providerConfigId,
      modelId: r.modelId,
      embeddingDimensions: r.embeddingDimensions,
    }));
  } catch {
    // Allow rendering settings page gracefully even before initial DB push
  }

  return (
    <AppShell user={user}>
      <SettingsClient
        initialProviders={initialProviders}
        initialRoutes={initialRoutes}
        isAdmin={user.role === "admin"}
        initialAllowSignup={allowSignup}
        initialParserConfig={parserConfig}
        storageInfo={storageInfo}
        oauthProviders={oauthProviders}
        initialSsoProviders={initialSsoProviders}
        appUrl={appUrl}
      />
    </AppShell>
  );
}
