import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import {
  buildOfflineRichHtmlDocument,
  hasRichOrMathContent,
  renderMarkdownWithKatex,
} from "../src/lib/markdown-katex.ts";
import {
  adjustForQuietHours,
  computeNotificationPlan,
  DEFAULT_NOTIFICATION_SETTINGS,
  isInQuietHours,
} from "../src/lib/notifications.ts";
import { normalizeIncomingShare } from "../src/lib/share-intent.ts";

const require = createRequire(import.meta.url);
const { buildNetworkSecurityConfigXml } = require("../plugins/withNetworkSecurityConfig.cjs") as {
  buildNetworkSecurityConfigXml: (extraHosts?: string[]) => string;
};

describe("Local FSRS Notification Scheduler", () => {
  it("detects overnight quiet hours and shifts notifications to quietEndHour", () => {
    const lateNight = new Date(2026, 4, 10, 23, 30, 0);
    assert.equal(isInQuietHours(lateNight, DEFAULT_NOTIFICATION_SETTINGS), true);

    const shifted = adjustForQuietHours(lateNight, DEFAULT_NOTIFICATION_SETTINGS);
    assert.equal(shifted.getDate(), 11);
    assert.equal(shifted.getHours(), 8);
    assert.equal(shifted.getMinutes(), 0);
  });

  it("plans due_batch and daily_reminder notifications without remote push", () => {
    const now = new Date(2026, 4, 10, 10, 0, 0);
    const dueSoon = new Date(2026, 4, 10, 14, 0, 0).toISOString();
    const dueSoon2 = new Date(2026, 4, 10, 14, 15, 0).toISOString();

    const plan = computeNotificationPlan(
      [dueSoon, dueSoon2],
      { ...DEFAULT_NOTIFICATION_SETTINGS, enabled: true, dailyHour: 20, dailyMinute: 0 },
      "zh-CN",
      now,
    );

    assert.ok(plan.length >= 2);
    const dueBatch = plan.find((p) => p.kind === "due_batch");
    assert.ok(dueBatch);
    assert.equal(dueBatch.dueCount, 2);
    assert.match(dueBatch.body, /2/);
  });

  it("returns empty schedule when reminders are disabled", () => {
    const plan = computeNotificationPlan(
      [new Date(Date.now() + 3600_000).toISOString()],
      { ...DEFAULT_NOTIFICATION_SETTINGS, enabled: false },
    );
    assert.equal(plan.length, 0);
  });
});

describe("Share Sheet / Share Intent Normalization", () => {
  it("extracts URL and title from shared web page payloads", () => {
    const res = normalizeIncomingShare({
      webUrl: "https://example.com/linear-algebra",
      text: "Linear Algebra Notes",
    });
    assert.deepEqual(res, {
      kind: "url",
      url: "https://example.com/linear-algebra",
      title: "Linear Algebra Notes",
    });
  });

  it("detects URL embedded in short shared text", () => {
    const res = normalizeIncomingShare({
      text: "Great paper - https://arxiv.org/abs/1706.03762",
    });
    assert.deepEqual(res, {
      kind: "url",
      url: "https://arxiv.org/abs/1706.03762",
      title: "Great paper",
    });
  });

  it("normalizes shared PDF and image files", () => {
    const pdf = normalizeIncomingShare({
      files: [{ path: "/tmp/lecture.pdf", fileName: "lecture.pdf", mimeType: "application/pdf" }],
    });
    assert.deepEqual(pdf, {
      kind: "file",
      uri: "file:///tmp/lecture.pdf",
      name: "lecture.pdf",
      mimeType: "application/pdf",
      isImage: false,
    });

    const img = normalizeIncomingShare({
      files: [{ path: "content://media/42", fileName: "board.jpg", mimeType: "image/jpeg" }],
    });
    assert.equal(img?.kind, "file");
    if (img?.kind === "file") {
      assert.equal(img.isImage, true);
      assert.equal(img.uri, "content://media/42");
    }
  });
});

describe("Offline Markdown + KaTeX Renderer", () => {
  it("distinguishes plain text from math/rich markdown", () => {
    assert.equal(hasRichOrMathContent("What is the capital of Japan?"), false);
    assert.equal(hasRichOrMathContent("Compute $\\int_0^1 x^2 dx$"), true);
    assert.equal(hasRichOrMathContent("# Heading\nSome text"), true);
  });

  it("renders inline & display KaTeX formulas and escapes raw HTML safely", () => {
    const html = renderMarkdownWithKatex(
      "## Formula\nEuler: $e^{i\\pi} + 1 = 0$\n\n$$\n\\sum_{n=1}^{\\infty} \\frac{1}{n^2}\n$$\n\n<script>alert(1)</script>",
    );
    assert.match(html, /class="katex"/);
    assert.match(html, /class="math-block"/);
    assert.ok(!html.includes("<script>alert(1)</script>"));
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  });

  it("builds a complete offline dark-mode HTML document with Geist tokens", () => {
    const doc = buildOfflineRichHtmlDocument({
      markdown: "Hello **Evalia** $x^2$",
      isDark: true,
      katexCss: ".katex{font-size:1em;}",
    });
    assert.match(doc, /<!DOCTYPE html>/);
    assert.match(doc, /color-scheme: dark/);
    assert.match(doc, /\.katex\{font-size:1em;\}/);
    assert.match(doc, /<strong>Evalia<\/strong>/);
  });
});

describe("Android Network Security Config Plugin", () => {
  it("blocks public cleartext HTTP while allowing localhost, LAN suffixes, and extra LAN IPs", () => {
    const xml = buildNetworkSecurityConfigXml(["192.168.1.42", "100.64.0.9"]);
    assert.match(xml, /<base-config cleartextTrafficPermitted="false">/);
    assert.match(xml, /<domain-config cleartextTrafficPermitted="true">/);
    assert.match(xml, /<domain includeSubdomains="true">ts\.net<\/domain>/);
    assert.match(xml, /<domain includeSubdomains="false">192\.168\.1\.42<\/domain>/);
    assert.match(xml, /<domain includeSubdomains="false">100\.64\.0\.9<\/domain>/);
  });
});
