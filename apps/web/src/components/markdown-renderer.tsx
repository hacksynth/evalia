"use client";

import type { SourceCitation } from "@evalia/db";
import { BookOpen, X } from "lucide-react";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

interface MarkdownRendererProps {
  content: string;
  citations?: SourceCitation[];
  compact?: boolean;
}

export function MarkdownRenderer({
  content,
  citations = [],
  compact = false,
}: MarkdownRendererProps) {
  const [activeCitationIdx, setActiveCitationIdx] = useState<number | null>(null);
  const activeCitation =
    activeCitationIdx !== null ? (citations[activeCitationIdx] ?? null) : null;

  return (
    <div className={compact ? "text-[14px] leading-relaxed" : "evalia-prose"}>
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
        {content}
      </ReactMarkdown>

      {citations.length > 0 && (
        <div className="mt-4 border-t border-[var(--color-hairline)] pt-3">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="type-mono-eyebrow mr-1">SOURCES</span>
            {citations.map((c, idx) => (
              <button
                key={`${c.chunkId}-${idx}`}
                type="button"
                onClick={() =>
                  setActiveCitationIdx((prev) => (prev === idx ? null : idx))
                }
                className="citation-pill"
              >
                [{idx + 1}] {c.sourceTitle.slice(0, 22)}
                {c.pageNumber ? ` · p.${c.pageNumber}` : ""}
              </button>
            ))}
          </div>

          {activeCitation && (
            <div className="rounded-[8px] border border-[var(--color-hairline-strong)] bg-[var(--color-canvas)] p-3.5 text-[13px]">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-medium text-[var(--color-ink)]">
                  <BookOpen size={13} />
                  <span>{activeCitation.sourceTitle}</span>
                  {activeCitation.pageNumber && (
                    <span className="font-mono text-[11px] text-[var(--color-mute)]">
                      p.{activeCitation.pageNumber}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveCitationIdx(null)}
                  className="btn btn-ghost !h-6 !w-6 !p-0"
                  aria-label="Close source preview"
                >
                  <X size={13} />
                </button>
              </div>
              {activeCitation.headingPath && activeCitation.headingPath.length > 0 && (
                <div className="mb-1.5 font-mono text-[11px] text-[var(--color-mute)]">
                  {activeCitation.headingPath.join(" / ")}
                </div>
              )}
              <p className="m-0 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--color-body)]">
                {activeCitation.excerpt}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
