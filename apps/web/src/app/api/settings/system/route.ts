import { db, systemSettings } from "@evalia/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser, isSignupAllowed } from "@/server/auth";

const updateSystemSchema = z.object({
  allowSignup: z.boolean(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const allowSignup = await isSignupAllowed();
  return NextResponse.json({ allowSignup, isAdmin: user.role === "admin" });
}

export async function PUT(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "admin") {
    return NextResponse.json({ error: "Admin permission required" }, { status: 403 });
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = updateSystemSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  await db
    .insert(systemSettings)
    .values({
      key: "allow_signup",
      value: parsed.data.allowSignup,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: {
        value: parsed.data.allowSignup,
        updatedAt: new Date(),
      },
    });

  return NextResponse.json({ ok: true, allowSignup: parsed.data.allowSignup });
}
