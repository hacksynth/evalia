import {
  BUILTIN_COMMUNITY_TEMPLATES,
  type EvaliaTemplateBundle,
  parseCommunityTemplateJson,
} from "@evalia/core";
import { db, sharedPackages } from "@evalia/db";
import { ResponseSizeLimitError, safeExternalFetch } from "@evalia/parsers";
import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import { cloneTemplateIntoUserWorkspace } from "@/server/template-service";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const contentType = request.headers.get("content-type") ?? "";
    let bundle: EvaliaTemplateBundle | null = null;
    let titleOverride: string | undefined;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Missing template JSON file" }, { status: 400 });
      }
      const rawJson = await file.text();
      bundle = parseCommunityTemplateJson(rawJson);
      const customTitle = formData.get("titleOverride");
      if (typeof customTitle === "string" && customTitle.trim()) {
        titleOverride = customTitle.trim();
      }
    } else {
      const body = (await request.json().catch(() => null)) as {
        builtinTemplateId?: string;
        shareSlug?: string;
        templateUrl?: string;
        templateJson?: string;
        titleOverride?: string;
      } | null;

      if (!body) {
        return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
      }
      if (typeof body.titleOverride === "string" && body.titleOverride.trim()) {
        titleOverride = body.titleOverride.trim();
      }

      if (body.builtinTemplateId) {
        const found = BUILTIN_COMMUNITY_TEMPLATES.find(
          (t) => t.templateId === body.builtinTemplateId,
        );
        if (!found) {
          return NextResponse.json({ error: "Built-in template not found" }, { status: 404 });
        }
        bundle = found;
      } else if (body.shareSlug) {
        const [pkg] = await db
          .select()
          .from(sharedPackages)
          .where(and(eq(sharedPackages.slug, body.shareSlug), eq(sharedPackages.isActive, true)));
        if (!pkg) {
          return NextResponse.json({ error: "Shared template not found" }, { status: 404 });
        }
        bundle = parseCommunityTemplateJson(JSON.stringify(pkg.snapshot));
        await db
          .update(sharedPackages)
          .set({ cloneCount: sql`${sharedPackages.cloneCount} + 1` })
          .where(eq(sharedPackages.id, pkg.id));
      } else if (body.templateUrl) {
        const res = await safeExternalFetch(body.templateUrl.trim(), {
          headers: { Accept: "application/json" },
          timeoutMs: 15_000,
        });
        if (!res.ok) {
          await res.cancel();
          return NextResponse.json(
            { error: `Failed to fetch remote template (HTTP ${res.status})` },
            { status: 400 },
          );
        }
        let rawText: string;
        try {
          rawText = await res.text(10 * 1024 * 1024);
        } catch (err) {
          if (err instanceof ResponseSizeLimitError) {
            return NextResponse.json({ error: "Template exceeds 10MB size limit" }, { status: 400 });
          }
          throw err;
        }
        bundle = parseCommunityTemplateJson(rawText);
      } else if (body.templateJson) {
        bundle = parseCommunityTemplateJson(body.templateJson);
      }
    }

    if (!bundle) {
      return NextResponse.json(
        { error: "Provide builtinTemplateId, shareSlug, templateUrl, or a template JSON file" },
        { status: 400 },
      );
    }

    const cloned = await cloneTemplateIntoUserWorkspace({
      userId: user.id,
      bundle,
      titleOverride,
    });

    return NextResponse.json(
      {
        ok: true,
        subject: cloned.subject,
        imported: {
          nodes: cloned.nodesCreated,
          practiceItems: cloned.itemsCreated,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to import community template" },
      { status: 400 },
    );
  }
}
