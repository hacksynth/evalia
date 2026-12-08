import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";
import { getPublicParserConfig, saveParserConfig } from "@/server/parser-config";

const parserConfigSchema = z.object({
  defaultPdfParser: z.enum(["auto", "builtin-pdf", "vision-pdf", "external-http"]),
  externalPreset: z.enum(["none", "docling", "mineru", "generic"]),
  externalEndpoint: z.string().max(500),
  externalApiKey: z.string().max(500).optional(),
  clearExternalApiKey: z.boolean().optional(),
  visionMaxPages: z.number().int().min(1).max(50),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const config = await getPublicParserConfig();
  return NextResponse.json({ config, isAdmin: user.role === "admin" });
}

export async function PUT(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "admin") {
    return NextResponse.json({ error: "Admin permission required" }, { status: 403 });
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = parserConfigSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid parser configuration" }, { status: 400 });
  }

  const config = await saveParserConfig(parsed.data);
  return NextResponse.json({ ok: true, config });
}
