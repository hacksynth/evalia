import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/auth";
import { buildExternalHttpParser } from "@/server/parser-config";

const testParserSchema = z.object({
  preset: z.enum(["docling", "mineru", "generic"]).optional(),
  endpoint: z.string().max(500).optional(),
  apiKey: z.string().max(500).optional(),
});

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "admin") {
    return NextResponse.json({ error: "Admin permission required" }, { status: 403 });
  }

  const rawBody = await request.json().catch(() => ({}));
  const parsed = testParserSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const parser = await buildExternalHttpParser({
    preset: parsed.data.preset,
    endpoint: parsed.data.endpoint,
    apiKey: parsed.data.apiKey?.trim() || null,
  });

  if (!parser) {
    return NextResponse.json(
      { ok: false, message: "External parser preset and endpoint must be configured first." },
      { status: 400 },
    );
  }

  const result = await parser.testConnection();
  return NextResponse.json(result);
}
