import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";
import { testOidcDiscoveryEndpoint } from "@/server/oidc";

const testSchema = z.object({
  issuerUrl: z.string().trim().min(1),
});

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "admin") {
    return NextResponse.json({ error: "Admin privileges required" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = testSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Issuer or Discovery URL is required" }, { status: 400 });
  }

  const result = await testOidcDiscoveryEndpoint(parsed.data.issuerUrl);
  return NextResponse.json(result);
}
