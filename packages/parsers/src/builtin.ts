import { extractText, getDocumentProxy } from "unpdf";
import { assertSafeExternalUrl } from "./ssrf.ts";
import type { DocumentParser, ParsedDocument, ParsedSection, ParserInput } from "./types.ts";

export class MarkdownParser implements DocumentParser {
  id = "builtin-markdown";
  supportedMimeTypes = ["text/markdown", "text/x-markdown"];

  async parse(input: ParserInput): Promise<ParsedDocument> {
    const raw = input.text ?? input.buffer?.toString("utf8") ?? "";
    const lines = raw.split(/\r?\n/);
    const sections: ParsedSection[] = [];
    const headingStack: Array<{ level: number; text: string }> = [];
    let buffer: string[] = [];
    let docTitle: string | undefined;
    let inFence = false;

    const flush = () => {
      const content = buffer.join("\n").trim();
      if (content) {
        sections.push({
          content,
          headingPath: headingStack.map((h) => h.text),
        });
      }
      buffer = [];
    };

    for (const line of lines) {
      if (/^```/.test(line.trim())) {
        inFence = !inFence;
        buffer.push(line);
        continue;
      }

      const headingMatch = !inFence ? line.match(/^(#{1,6})\s+(.+?)\s*$/) : null;
      if (headingMatch) {
        flush();
        const level = headingMatch[1]!.length;
        const title = headingMatch[2]!.trim();
        if (!docTitle && level === 1) docTitle = title;
        while (headingStack.length > 0 && headingStack[headingStack.length - 1]!.level >= level) {
          headingStack.pop();
        }
        headingStack.push({ level, text: title });
        buffer.push(line);
      } else {
        buffer.push(line);
      }
    }
    flush();

    return {
      title: docTitle ?? input.filename,
      sections,
    };
  }
}

export class PlainTextParser implements DocumentParser {
  id = "builtin-txt";
  supportedMimeTypes = ["text/plain"];

  async parse(input: ParserInput): Promise<ParsedDocument> {
    const raw = (input.text ?? input.buffer?.toString("utf8") ?? "").trim();
    return {
      title: input.filename,
      sections: raw ? [{ content: raw }] : [],
    };
  }
}

export class TextPdfParser implements DocumentParser {
  id = "builtin-pdf";
  supportedMimeTypes = ["application/pdf"];

  async parse(input: ParserInput): Promise<ParsedDocument> {
    if (!input.buffer) {
      throw new Error("TextPdfParser requires an input buffer");
    }
    const pdf = await getDocumentProxy(new Uint8Array(input.buffer));
    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    const pages = Array.isArray(text) ? text : [String(text)];
    const sections: ParsedSection[] = [];

    pages.forEach((pageText, index) => {
      const cleaned = pageText.trim();
      if (cleaned) {
        sections.push({
          content: cleaned,
          pageNumber: index + 1,
        });
      }
    });

    return {
      title: input.filename,
      pageCount: totalPages,
      sections,
    };
  }
}

function stripHtmlToText(html: string): { title?: string; body: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1]?.replace(/\s+/g, " ").trim();
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|section|article)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, body };
}

export class WebUrlParser implements DocumentParser {
  id = "builtin-url";
  supportedMimeTypes = ["text/html", "application/xhtml+xml"];

  async parse(input: ParserInput): Promise<ParsedDocument> {
    if (!input.url) {
      throw new Error("WebUrlParser requires a url");
    }
    const safeUrl = await assertSafeExternalUrl(input.url);
    const response = await fetch(safeUrl.toString(), {
      headers: {
        "User-Agent": "EvaliaBot/0.1 (+https://github.com/hacksynth/evalia)",
        Accept: "text/html, text/markdown, text/plain;q=0.9",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch URL (${response.status})`);
    }

    const contentType = response.headers.get("content-type") ?? "";
    const text = await response.text();

    if (contentType.includes("markdown")) {
      return new MarkdownParser().parse({ text, filename: safeUrl.hostname });
    }
    if (contentType.includes("text/plain")) {
      return new PlainTextParser().parse({ text, filename: safeUrl.hostname });
    }

    const { title, body } = stripHtmlToText(text);
    return {
      title: title || safeUrl.hostname,
      sections: body ? [{ content: body }] : [],
    };
  }
}

export class ParserRegistry {
  private parsers = new Map<string, DocumentParser>();

  constructor() {
    this.register(new MarkdownParser());
    this.register(new PlainTextParser());
    this.register(new TextPdfParser());
    this.register(new WebUrlParser());
  }

  register(parser: DocumentParser): void {
    this.parsers.set(parser.id, parser);
  }

  getById(id: string): DocumentParser | undefined {
    return this.parsers.get(id);
  }

  resolveForMime(mimeType: string): DocumentParser | undefined {
    const cleanMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
    for (const parser of this.parsers.values()) {
      if (parser.supportedMimeTypes.includes(cleanMime)) {
        return parser;
      }
    }
    return undefined;
  }

  list(): DocumentParser[] {
    return [...this.parsers.values()];
  }
}

export const defaultParserRegistry = new ParserRegistry();
