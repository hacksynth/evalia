import { isBootstrapAdminEmail, isEmailDomainAllowed, isEmailVerifiedClaim } from "@evalia/core";
import { accounts, db, sessions, systemSettings, users, verifications } from "@evalia/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { bearer, genericOAuth, type GenericOAuthConfig } from "better-auth/plugins";
import { count, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { getTrustedDesktopOrigins } from "@/server/client-cors";
import { listRuntimeOidcProviders, type RuntimeOidcProviderConfig } from "@/server/oidc";

export type EvaliaAuthMode = "standard" | "local_single_user";
export type OAuthProviderId = "github" | "google";

export function getEnabledOAuthProviders(): OAuthProviderId[] {
  const enabled: OAuthProviderId[] = [];
  if (process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim()) {
    enabled.push("github");
  }
  if (process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()) {
    enabled.push("google");
  }
  return enabled;
}

function buildSocialProviders() {
  const providers: {
    github?: { clientId: string; clientSecret: string };
    google?: { clientId: string; clientSecret: string };
  } = {};

  if (process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim()) {
    providers.github = {
      clientId: process.env.GITHUB_CLIENT_ID.trim(),
      clientSecret: process.env.GITHUB_CLIENT_SECRET.trim(),
    };
  }
  if (process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()) {
    providers.google = {
      clientId: process.env.GOOGLE_CLIENT_ID.trim(),
      clientSecret: process.env.GOOGLE_CLIENT_SECRET.trim(),
    };
  }

  return Object.keys(providers).length > 0 ? providers : undefined;
}

export interface EvaliaSessionUser {
  id: string;
  name: string;
  email: string;
  role: "admin" | "user";
  locale: "en" | "zh-CN";
  isLocalSingleUser: boolean;
}

export function getAuthMode(): EvaliaAuthMode {
  return process.env.EVALIA_AUTH_MODE === "local_single_user"
    ? "local_single_user"
    : "standard";
}

export async function isSignupAllowed(): Promise<boolean> {
  try {
    const [row] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, "allow_signup"));
    if (row && typeof row.value === "boolean") {
      return row.value;
    }
  } catch {
    // Fallback to env if table is not yet initialized
  }
  return process.env.ALLOW_SIGNUP !== "false";
}

function toGenericOAuthConfigs(oidcList: RuntimeOidcProviderConfig[]): GenericOAuthConfig[] {
  return oidcList.map((cfg) => ({
    providerId: cfg.providerId,
    name: cfg.name,
    discoveryUrl: cfg.discoveryUrl,
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret || undefined,
    scopes: cfg.scopes,
    pkce: cfg.pkce,
    disableSignUp: !cfg.autoProvision,
    mapProfileToUser: (profile) => {
      const email =
        typeof profile.email === "string"
          ? profile.email
          : typeof profile.preferred_username === "string" && profile.preferred_username.includes("@")
            ? profile.preferred_username
            : "";

      if (cfg.allowedDomains.length > 0 && (!email || !isEmailDomainAllowed(email, cfg.allowedDomains))) {
        throw new Error(
          `SSO login denied: email domain is not in the allowed list (${cfg.allowedDomains.join(", ")}).`,
        );
      }

      const displayName =
        (typeof profile.name === "string" && profile.name.trim()) ||
        (typeof profile.preferred_username === "string" && profile.preferred_username.trim()) ||
        email.split("@")[0] ||
        "SSO Learner";

      return {
        email: email || undefined,
        name: displayName,
        image: typeof profile.picture === "string" ? profile.picture : undefined,
        // Only trust an explicit email_verified=true claim; a missing claim must not
        // let an SSO identity be linked to an existing local account.
        emailVerified: isEmailVerifiedClaim(profile.email_verified),
      };
    },
  }));
}

function createAuthInstance(oidcList: RuntimeOidcProviderConfig[]) {
  const genericConfigs = toGenericOAuthConfigs(oidcList);
  const plugins = [
    ...(genericConfigs.length > 0 ? [genericOAuth({ config: genericConfigs })] : []),
    bearer(),
    nextCookies(),
  ];

  const baseURL =
    process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  return betterAuth({
    // Production startup refuses missing/placeholder secrets (see instrumentation.ts);
    // the fallback only applies to local development.
    secret:
      process.env.BETTER_AUTH_SECRET ?? "evalia-dev-secret-change-in-production-32chars",
    baseURL,
    trustedOrigins: [baseURL, ...getTrustedDesktopOrigins()],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
    },
    socialProviders: buildSocialProviders(),
    user: {
      additionalFields: {
        role: {
          type: "string",
          defaultValue: "user",
          input: false,
        },
        locale: {
          type: "string",
          defaultValue: "zh-CN",
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const bootstrapAdmins = process.env.EVALIA_ADMIN_EMAIL?.trim();
            if (bootstrapAdmins) {
              // Explicit admin allowlist: listed emails become admin, and until one of them
              // has registered nobody else can sign up, so a fresh public instance can't be claimed.
              if (isBootstrapAdminEmail(user.email, bootstrapAdmins)) {
                return { data: { ...user, role: "admin" } };
              }
              const [adminCount] = await db
                .select({ value: count() })
                .from(users)
                .where(eq(users.role, "admin"));
              if (Number(adminCount?.value ?? 0) === 0) {
                throw new Error("This instance is awaiting administrator setup.");
              }
            } else {
              const [existingCount] = await db.select({ value: count() }).from(users);
              if (Number(existingCount?.value ?? 0) === 0) {
                return { data: { ...user, role: "admin" } };
              }
            }

            const allowed = await isSignupAllowed();
            if (!allowed) {
              throw new Error("Public registration is disabled by the administrator.");
            }

            return {
              data: {
                ...user,
                role: "user",
              },
            };
          },
        },
      },
    },
    plugins,
  });
}

type BetterAuthInstance = ReturnType<typeof createAuthInstance>;

let cachedAuthInstance: BetterAuthInstance | null = null;
let cachedAuthTimestamp = 0;
const AUTH_CACHE_TTL_MS = 30_000;

/**
 * Invalidates the cached Better Auth instance after admin edits OIDC SSO providers.
 */
export function invalidateAuthInstance(): void {
  cachedAuthInstance = null;
  cachedAuthTimestamp = 0;
}

/**
 * Returns a Better Auth instance dynamically wired with active Enterprise/Campus OIDC SSO providers.
 */
export async function getAuth(): Promise<BetterAuthInstance> {
  const now = Date.now();
  if (cachedAuthInstance && now - cachedAuthTimestamp < AUTH_CACHE_TTL_MS) {
    return cachedAuthInstance;
  }

  const oidcList = await listRuntimeOidcProviders();
  cachedAuthInstance = createAuthInstance(oidcList);
  cachedAuthTimestamp = now;
  return cachedAuthInstance;
}

/** Backwards-compatible default export for static callers */
export const auth = createAuthInstance([]);

const LOCAL_USER_ID = "local-single-user";

async function ensureLocalSingleUser(): Promise<EvaliaSessionUser> {
  const [existing] = await db.select().from(users).where(eq(users.id, LOCAL_USER_ID));
  if (existing) {
    return {
      id: existing.id,
      name: existing.name,
      email: existing.email,
      role: existing.role,
      locale: existing.locale,
      isLocalSingleUser: true,
    };
  }

  const [created] = await db
    .insert(users)
    .values({
      id: LOCAL_USER_ID,
      name: "Local Learner",
      email: "local@evalia.local",
      emailVerified: true,
      role: "admin",
      locale: "zh-CN",
    })
    .onConflictDoNothing()
    .returning();

  const row = created ?? {
    id: LOCAL_USER_ID,
    name: "Local Learner",
    email: "local@evalia.local",
    role: "admin" as const,
    locale: "zh-CN" as const,
  };

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    locale: row.locale,
    isLocalSingleUser: true,
  };
}

export async function getCurrentUser(): Promise<EvaliaSessionUser | null> {
  if (getAuthMode() === "local_single_user") {
    try {
      return await ensureLocalSingleUser();
    } catch {
      return {
        id: LOCAL_USER_ID,
        name: "Local Learner",
        email: "local@evalia.local",
        role: "admin",
        locale: "zh-CN",
        isLocalSingleUser: true,
      };
    }
  }

  try {
    const authInstance = await getAuth();
    const session = await authInstance.api.getSession({
      headers: await headers(),
    });
    if (!session?.user) return null;

    const [dbUser] = await db.select().from(users).where(eq(users.id, session.user.id));
    return {
      id: session.user.id,
      name: dbUser?.name ?? session.user.name,
      email: dbUser?.email ?? session.user.email,
      role: dbUser?.role ?? "user",
      locale: dbUser?.locale ?? "zh-CN",
      isLocalSingleUser: false,
    };
  } catch {
    return null;
  }
}
