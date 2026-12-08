import katex from "katex";
import { DARK_COLORS, LIGHT_COLORS } from "../theme/tokens.ts";

/**
 * Returns true if the given content contains LaTeX math delimiters or rich Markdown
 * structures (tables, fenced code blocks, headings) that benefit from the offline
 * KaTeX WebView renderer. Plain text cards can be rendered directly with native Text
 * for 60fps swipe performance.
 */
export function hasRichOrMathContent(input: string | null | undefined): boolean {
  if (!input) return false;
  return (
    /\$\$[\s\S]+?\$\$/.test(input) ||
    /(^|[^\\])\$[^\s$][^$\n]*?\$/.test(input) ||
    /\\\([\s\S]+?\\\)/.test(input) ||
    /\\\[[\s\S]+?\\\]/.test(input) ||
    /```[\s\S]*?```/.test(input) ||
    /^#{1,4}\s+/m.test(input) ||
    /^\|.+\|$/m.test(input)
  );
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderKatexSafe(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), {
      displayMode,
      throwOnError: false,
      strict: "ignore",
      trust: false,
    });
  } catch {
    return `<code class="math-fallback">${escapeHtml(tex)}</code>`;
  }
}

function renderInline(raw: string): string {
  const placeholders: string[] = [];
  const stash = (html: string): string => {
    const idx = placeholders.length;
    placeholders.push(html);
    return `@@EVALIA_PH_${idx}@@`;
  };

  let text = raw;

  // 1. Inline code spans first so math inside code is never interpreted
  text = text.replace(/`([^`\n]+)`/g, (_m, code: string) => stash(`<code>${escapeHtml(code)}</code>`));

  // 2. Display math inside inline context (rare) and inline math ($...$, \(...\))
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) =>
    stash(`<div class="math-block">${renderKatexSafe(expr, true)}</div>`),
  );
  text = text.replace(/\\\[([\s\S]+?)\\\]/g, (_m, expr: string) =>
    stash(`<div class="math-block">${renderKatexSafe(expr, true)}</div>`),
  );
  text = text.replace(/\\\(([\s\S]+?)\\\)/g, (_m, expr: string) =>
    stash(renderKatexSafe(expr, false)),
  );
  text = text.replace(/(^|[^\\$])\$([^\s$](?:[^$\n]*?[^\s$])?)\$/g, (_m, prefix: string, expr: string) => {
    return `${prefix}${stash(renderKatexSafe(expr, false))}`;
  });

  // 3. Escape remaining HTML
  text = escapeHtml(text);

  // 4. Links [label](https://...)
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) => {
    return `<a href="${url}" rel="noopener noreferrer">${label}</a>`;
  });

  // 5. Bold, italic, strikethrough
  text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  text = text.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
  text = text.replace(/~~([^~]+)~~/g, "<del>$1</del>");

  // 6. Restore placeholders
  return text.replace(
    /@@EVALIA_PH_(\d+)@@/g,
    (_m, idxStr: string) => placeholders[Number(idxStr)] ?? "",
  );
}

function isTableDivider(line: string): boolean {
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(line.trim());
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

/**
 * Compiles Markdown with LaTeX math ($$...$$, $...$, \[...\], \(...\)),
 * GFM tables, code blocks, lists, and blockquotes into clean HTML.
 */
export function renderMarkdownWithKatex(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const out: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith("```")) {
        codeLines.push(lines[i]!);
        i++;
      }
      if (i < lines.length) i++;
      const langClass = lang ? ` class="lang-${escapeHtml(lang)}"` : "";
      out.push(`<pre><code${langClass}>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // Standalone display math block ($$...$$ or \[...\])
    if (trimmed === "$$" || trimmed === "\\[") {
      const closer = trimmed === "$$" ? "$$" : "\\]";
      const mathLines: string[] = [];
      i++;
      while (i < lines.length && lines[i]!.trim() !== closer) {
        mathLines.push(lines[i]!);
        i++;
      }
      if (i < lines.length) i++;
      out.push(`<div class="math-block">${renderKatexSafe(mathLines.join("\n"), true)}</div>`);
      continue;
    }
    if (
      (trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length > 4) ||
      (trimmed.startsWith("\\[") && trimmed.endsWith("\\]") && trimmed.length > 4)
    ) {
      const expr = trimmed.slice(2, -2);
      out.push(`<div class="math-block">${renderKatexSafe(expr, true)}</div>`);
      i++;
      continue;
    }

    // Heading (# .. ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      out.push(`<h${level}>${renderInline(headingMatch[2]!)}</h${level}>`);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push("<hr />");
      i++;
      continue;
    }

    // GFM Table
    if (line.includes("|") && i + 1 < lines.length && isTableDivider(lines[i + 1]!)) {
      const headers = splitTableRow(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().includes("|") && lines[i]!.trim().length > 0) {
        bodyRows.push(splitTableRow(lines[i]!));
        i++;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join("")}</tr></thead>`;
      const tbody = `<tbody>${bodyRows
        .map((row) => `<tr>${row.map((cell) => `<td>${renderInline(cell)}</td>`).join("")}</tr>`)
        .join("")}</tbody>`;
      out.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith(">")) {
        quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ""));
        i++;
      }
      out.push(`<blockquote>${renderMarkdownWithKatex(quoteLines.join("\n"))}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i]!.trim())) {
        items.push(`<li>${renderInline(lines[i]!.trim().replace(/^[-*+]\s+/, ""))}</li>`);
        i++;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i]!.trim())) {
        items.push(`<li>${renderInline(lines[i]!.trim().replace(/^\d+\.\s+/, ""))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim().length > 0 &&
      !lines[i]!.trim().startsWith("```") &&
      !lines[i]!.trim().startsWith("#") &&
      !lines[i]!.trim().startsWith(">") &&
      !/^[-*+]\s+/.test(lines[i]!.trim()) &&
      !/^\d+\.\s+/.test(lines[i]!.trim()) &&
      lines[i]!.trim() !== "$$" &&
      lines[i]!.trim() !== "\\["
    ) {
      paraLines.push(lines[i]!.trim());
      i++;
    }
    out.push(`<p>${renderInline(paraLines.join(" "))}</p>`);
  }

  return out.join("\n");
}

export interface OfflineDocumentOptions {
  markdown: string;
  isDark: boolean;
  katexCss: string;
  compact?: boolean;
  fontSize?: number;
}

/**
 * Wraps rendered Markdown + KaTeX HTML into a self-contained offline HTML document
 * styled with Evalia Geist tokens and auto-height reporting for React Native WebView.
 */
export function buildOfflineRichHtmlDocument(options: OfflineDocumentOptions): string {
  const c = options.isDark ? DARK_COLORS : LIGHT_COLORS;
  const bodyHtml = renderMarkdownWithKatex(options.markdown);
  const fontSize = options.fontSize ?? (options.compact ? 15 : 16);
  const padding = options.compact ? "2px 0" : "4px 2px 24px 2px";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<style>
${options.katexCss}
:root {
  color-scheme: ${options.isDark ? "dark" : "light"};
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: transparent;
  color: ${c.ink};
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans SC", Roboto, sans-serif;
  font-size: ${fontSize}px;
  line-height: 1.68;
  -webkit-font-smoothing: antialiased;
  overflow-x: hidden;
  word-wrap: break-word;
}
#root {
  padding: ${padding};
}
h1, h2, h3, h4 {
  color: ${c.ink};
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.35;
  margin: 1.25em 0 0.55em;
}
h1:first-child, h2:first-child, h3:first-child, p:first-child { margin-top: 0; }
h1 { font-size: 1.4em; border-bottom: 1px solid ${c.hairline}; padding-bottom: 0.3em; }
h2 { font-size: 1.2em; }
h3 { font-size: 1.06em; }
p { margin: 0 0 0.85em; color: ${c.ink}; }
p:last-child { margin-bottom: 0; }
ul, ol { margin: 0 0 0.9em; padding-left: 1.35em; }
li { margin-bottom: 0.35em; }
strong { font-weight: 600; color: ${c.ink}; }
a { color: ${c.link}; text-decoration: none; }
code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.88em;
  background: ${c.hairlineSoft};
  border: 1px solid ${c.hairline};
  border-radius: 5px;
  padding: 0.1em 0.35em;
}
pre {
  background: ${c.canvasElevated};
  border: 1px solid ${c.hairline};
  border-radius: 10px;
  padding: 12px 14px;
  overflow-x: auto;
  margin: 0.9em 0;
}
pre code {
  background: transparent;
  border: none;
  padding: 0;
  font-size: 0.85em;
  line-height: 1.5;
}
blockquote {
  margin: 0.9em 0;
  padding: 8px 14px;
  border-left: 3px solid ${c.link};
  background: ${c.hairlineSoft};
  border-radius: 0 8px 8px 0;
  color: ${c.body};
}
hr {
  border: none;
  border-top: 1px solid ${c.hairline};
  margin: 1.2em 0;
}
.math-block {
  overflow-x: auto;
  padding: 6px 2px;
  margin: 0.8em 0;
  text-align: center;
}
.katex-display { margin: 0 !important; }
.table-wrap {
  overflow-x: auto;
  margin: 0.9em 0;
  border: 1px solid ${c.hairline};
  border-radius: 10px;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9em;
}
th, td {
  padding: 8px 10px;
  text-align: left;
  border-bottom: 1px solid ${c.hairline};
}
th {
  background: ${c.hairlineSoft};
  font-weight: 600;
}
tr:last-child td { border-bottom: none; }
</style>
</head>
<body>
<div id="root">${bodyHtml}</div>
<script>
(function() {
  function reportHeight() {
    var root = document.getElementById("root");
    if (!root || !window.ReactNativeWebView) return;
    var h = Math.ceil(root.getBoundingClientRect().height);
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: "height", height: h }));
  }
  window.addEventListener("load", reportHeight);
  setTimeout(reportHeight, 60);
  setTimeout(reportHeight, 250);
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(reportHeight).observe(document.getElementById("root"));
  }
})();
</script>
</body>
</html>`;
}
