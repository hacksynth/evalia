import { accounts, db, sessions, systemSettings, users, verifications } from "@evalia/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { count, eq } from "drizzle-orm";
import { headers } from "next/headers";

export type EvaliaAuthMode = "standard" | "local_single_user";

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

export const auth = betterAuth({
  secret:
    process.env.BETTER_AUTH_SECRET ?? "evalia-dev-secret-change-in-production-32chars",
  baseURL: process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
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
          const [existingCount] = await db.select({ value: count() }).from(users);
          const totalUsers = Number(existingCount?.value ?? 0);

          if (totalUsers === 0) {
            return {
              data: {
                ...user,
                role: "admin",
              },
            };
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
  plugins: [nextCookies()],
});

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
    const session = await auth.api.getSession({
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
