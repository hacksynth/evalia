export type PortableItemType =
  | "flashcard"
  | "single_choice"
  | "multiple_choice"
  | "fill_blank"
  | "short_answer";

export interface PortableRubricCriterion {
  id: string;
  criterion: string;
  weight: number;
  expectedKeyPoints: string[];
}

export interface PortablePromptData {
  question: string;
  options?: Array<{ id: string; text: string }>;
  correctOptionIds?: string[];
  answer?: string;
  acceptedAnswers?: string[];
  explanation: string;
  hints?: string[];
}

export interface PortablePracticeItem {
  id?: string;
  conceptTitle?: string;
  itemType: PortableItemType;
  promptData: PortablePromptData;
  rubric?: PortableRubricCriterion[] | null;
  allowVariants?: boolean;
  tags?: string[];
}

export interface EvaliaQuestionBankBundle {
  schemaVersion: "evalia.qbank.v1";
  exportedAt: string;
  subjectTitle: string;
  language: "en" | "zh-CN";
  items: PortablePracticeItem[];
}

export interface PortableConceptNodeBackup {
  id: string;
  parentId: string | null;
  orderIndex: number;
  depth: number;
  title: string;
  summary: string | null;
  learningObjectives: string[];
  lessonMarkdown: string | null;
  lessonStatus: "empty" | "generating" | "ready";
  masteryScore: number;
  masteryStatus: "unstarted" | "learning" | "practicing" | "mastered" | "at_risk";
}

export interface PortablePracticeItemBackup {
  id: string;
  conceptNodeId: string;
  itemType: PortableItemType;
  promptData: PortablePromptData;
  rubric: PortableRubricCriterion[] | null;
  allowVariants: boolean;
  origin: "ai_generated" | "tutor_converted" | "exam_mistake" | "manual" | "imported";
  fsrsState: number;
  dueAt: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  lastReviewAt: string | null;
  isSuspended: boolean;
}

export interface PortablePracticeReviewBackup {
  practiceItemId: string;
  reviewedAt: string;
  reviewMode: "exact" | "variant" | "exam_sync";
  renderedPrompt: PortablePromptData;
  userAnswer: unknown;
  isCorrect: boolean | null;
  aiScore: number | null;
  aiFeedback: unknown;
  rating: number;
  durationMs: number | null;
}

export interface PortableExamQuestionBackup {
  conceptNodeId: string;
  sourcePracticeItemId: string | null;
  orderIndex: number;
  questionType: PortableItemType;
  points: number;
  promptData: PortablePromptData;
  rubric: PortableRubricCriterion[] | null;
  userAnswer: unknown;
  flagged: boolean;
  earnedPoints: number | null;
  gradingStatus: "pending" | "graded" | "failed";
  gradingDetail: unknown;
}

export interface PortableExamBackup {
  id: string;
  title: string;
  blueprint: Record<string, unknown>;
  status: "generating" | "ready" | "in_progress" | "grading" | "graded" | "failed";
  startedAt: string | null;
  submittedAt: string | null;
  totalPoints: number;
  earnedPoints: number | null;
  percentageScore: number | null;
  diagnosticReport: unknown;
  questions: PortableExamQuestionBackup[];
}

export interface EvaliaSubjectBackupBundle {
  schemaVersion: "evalia.backup.v1";
  exportedAt: string;
  subject: {
    title: string;
    description: string | null;
    goalPrompt: string | null;
    language: "en" | "zh-CN";
  };
  conceptNodes: PortableConceptNodeBackup[];
  practiceItems: PortablePracticeItemBackup[];
  practiceReviews: PortablePracticeReviewBackup[];
  exams: PortableExamBackup[];
}

// =============================================================================
// JSON Question Bank & Full Backup Codecs
// =============================================================================

export function serializeQuestionBankJson(params: {
  subjectTitle: string;
  language: "en" | "zh-CN";
  items: PortablePracticeItem[];
}): string {
  const bundle: EvaliaQuestionBankBundle = {
    schemaVersion: "evalia.qbank.v1",
    exportedAt: new Date().toISOString(),
    subjectTitle: params.subjectTitle,
    language: params.language,
    items: params.items,
  };
  return JSON.stringify(bundle, null, 2);
}

const VALID_ITEM_TYPES = new Set<PortableItemType>([
  "flashcard",
  "single_choice",
  "multiple_choice",
  "fill_blank",
  "short_answer",
]);

function normalizePortableItem(raw: Record<string, unknown>): PortablePracticeItem | null {
  const itemTypeRaw = String(raw.itemType ?? raw.type ?? "flashcard").trim();
  const itemType: PortableItemType = VALID_ITEM_TYPES.has(itemTypeRaw as PortableItemType)
    ? (itemTypeRaw as PortableItemType)
    : "flashcard";

  const pd =
    raw.promptData && typeof raw.promptData === "object"
      ? (raw.promptData as Record<string, unknown>)
      : raw;

  const question = String(pd.question ?? pd.front ?? pd.prompt ?? "").trim();
  if (!question) return null;

  const options = Array.isArray(pd.options)
    ? pd.options
        .map((opt, idx) => {
          if (typeof opt === "string") {
            return { id: String.fromCharCode(65 + idx), text: opt.trim() };
          }
          if (opt && typeof opt === "object") {
            const o = opt as Record<string, unknown>;
            return {
              id: String(o.id ?? String.fromCharCode(65 + idx)),
              text: String(o.text ?? o.label ?? "").trim(),
            };
          }
          return null;
        })
        .filter((o): o is { id: string; text: string } => Boolean(o && o.text))
    : undefined;

  const correctOptionIds = Array.isArray(pd.correctOptionIds)
    ? pd.correctOptionIds.map(String)
    : undefined;

  const acceptedAnswers = Array.isArray(pd.acceptedAnswers)
    ? pd.acceptedAnswers.map(String).filter(Boolean)
    : undefined;

  const answer =
    typeof pd.answer === "string"
      ? pd.answer.trim()
      : typeof pd.back === "string"
        ? pd.back.trim()
        : undefined;

  const explanation = String(pd.explanation ?? answer ?? "").trim();

  const rubric = Array.isArray(raw.rubric)
    ? raw.rubric
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
        .map((r, idx) => ({
          id: String(r.id ?? `r-${idx + 1}`),
          criterion: String(r.criterion ?? `Criterion ${idx + 1}`),
          weight: Number(r.weight ?? 1),
          expectedKeyPoints: Array.isArray(r.expectedKeyPoints)
            ? r.expectedKeyPoints.map(String)
            : [],
        }))
    : null;

  return {
    conceptTitle:
      typeof raw.conceptTitle === "string" && raw.conceptTitle.trim()
        ? raw.conceptTitle.trim()
        : undefined,
    itemType,
    promptData: {
      question,
      options: options && options.length > 0 ? options : undefined,
      correctOptionIds:
        correctOptionIds && correctOptionIds.length > 0 ? correctOptionIds : undefined,
      answer: answer || undefined,
      acceptedAnswers:
        acceptedAnswers && acceptedAnswers.length > 0 ? acceptedAnswers : undefined,
      explanation,
    },
    rubric: rubric && rubric.length > 0 ? rubric : null,
    allowVariants: raw.allowVariants !== false,
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : undefined,
  };
}

export function parseQuestionBankJson(jsonText: string): {
  subjectTitle?: string;
  items: PortablePracticeItem[];
} {
  const parsed = JSON.parse(jsonText) as unknown;

  // Accept full backup JSON as question bank source too
  if (
    parsed &&
    typeof parsed === "object" &&
    (parsed as Record<string, unknown>).schemaVersion === "evalia.backup.v1"
  ) {
    const backup = parseSubjectBackupJson(jsonText);
    const nodeTitleById = new Map(backup.conceptNodes.map((n) => [n.id, n.title]));
    return {
      subjectTitle: backup.subject.title,
      items: backup.practiceItems.map((item) => ({
        conceptTitle: nodeTitleById.get(item.conceptNodeId),
        itemType: item.itemType,
        promptData: item.promptData,
        rubric: item.rubric,
        allowVariants: item.allowVariants,
      })),
    };
  }

  let rawList: unknown[] = [];
  let subjectTitle: string | undefined;

  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.subjectTitle === "string") subjectTitle = obj.subjectTitle;
    if (Array.isArray(obj.items)) rawList = obj.items;
    else if (Array.isArray(obj.questions)) rawList = obj.questions;
    else if (Array.isArray(obj.cards)) rawList = obj.cards;
  }

  const items = rawList
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
    .map(normalizePortableItem)
    .filter((x): x is PortablePracticeItem => x !== null);

  return { subjectTitle, items };
}

export function serializeSubjectBackupJson(bundle: EvaliaSubjectBackupBundle): string {
  return JSON.stringify(bundle, null, 2);
}

export function parseSubjectBackupJson(jsonText: string): EvaliaSubjectBackupBundle {
  const parsed = JSON.parse(jsonText) as Partial<EvaliaSubjectBackupBundle>;
  if (!parsed || parsed.schemaVersion !== "evalia.backup.v1") {
    throw new Error(
      'Unsupported backup format: expected schemaVersion "evalia.backup.v1".',
    );
  }
  if (!parsed.subject || typeof parsed.subject.title !== "string" || !parsed.subject.title.trim()) {
    throw new Error("Invalid backup: missing subject title.");
  }
  return {
    schemaVersion: "evalia.backup.v1",
    exportedAt: parsed.exportedAt ?? new Date().toISOString(),
    subject: {
      title: parsed.subject.title.trim(),
      description: parsed.subject.description ?? null,
      goalPrompt: parsed.subject.goalPrompt ?? null,
      language: parsed.subject.language === "en" ? "en" : "zh-CN",
    },
    conceptNodes: Array.isArray(parsed.conceptNodes) ? parsed.conceptNodes : [],
    practiceItems: Array.isArray(parsed.practiceItems) ? parsed.practiceItems : [],
    practiceReviews: Array.isArray(parsed.practiceReviews) ? parsed.practiceReviews : [],
    exams: Array.isArray(parsed.exams) ? parsed.exams : [],
  };
}

// =============================================================================
// Markdown Question Bank & Subject Notes Export / Import
// =============================================================================

export function exportSubjectToMarkdown(params: {
  subjectTitle: string;
  description?: string | null;
  language: "en" | "zh-CN";
  concepts?: Array<{
    title: string;
    summary?: string | null;
    lessonMarkdown?: string | null;
  }>;
  items: PortablePracticeItem[];
}): string {
  const lines: string[] = [
    "---",
    `format: evalia.markdown.v1`,
    `subject: ${params.subjectTitle}`,
    `language: ${params.language}`,
    `exportedAt: ${new Date().toISOString()}`,
    "---",
    "",
    `# ${params.subjectTitle}`,
    "",
  ];

  if (params.description?.trim()) {
    lines.push(params.description.trim(), "");
  }

  // Group items by conceptTitle
  const itemsByConcept = new Map<string, PortablePracticeItem[]>();
  for (const item of params.items) {
    const key = item.conceptTitle?.trim() || "General";
    const list = itemsByConcept.get(key) ?? [];
    list.push(item);
    itemsByConcept.set(key, list);
  }

  const conceptOrder: string[] = [];
  const conceptMap = new Map<
    string,
    { title: string; summary?: string | null; lessonMarkdown?: string | null }
  >();
  for (const c of params.concepts ?? []) {
    conceptOrder.push(c.title);
    conceptMap.set(c.title, c);
  }
  for (const key of itemsByConcept.keys()) {
    if (!conceptMap.has(key)) {
      conceptOrder.push(key);
    }
  }

  let qIndex = 1;
  for (const title of conceptOrder) {
    lines.push(`## ${title}`, "");
    const concept = conceptMap.get(title);
    if (concept?.summary?.trim()) {
      lines.push(`> ${concept.summary.trim()}`, "");
    }
    if (concept?.lessonMarkdown?.trim()) {
      lines.push(concept.lessonMarkdown.trim(), "");
    }

    const conceptItems = itemsByConcept.get(title) ?? [];
    for (const item of conceptItems) {
      lines.push(`### Q${qIndex++} [${item.itemType}]`);
      lines.push(item.promptData.question.trim(), "");

      if (item.promptData.options && item.promptData.options.length > 0) {
        const correctSet = new Set(item.promptData.correctOptionIds ?? []);
        for (const opt of item.promptData.options) {
          const mark = correctSet.has(opt.id) ? "x" : " ";
          lines.push(`- [${mark}] (${opt.id}) ${opt.text}`);
        }
        lines.push("");
      }

      if (item.promptData.acceptedAnswers && item.promptData.acceptedAnswers.length > 0) {
        lines.push(`**Answer:** ${item.promptData.acceptedAnswers.join(" | ")}`);
      } else if (item.promptData.answer) {
        lines.push(`**Answer:** ${item.promptData.answer}`);
      }

      if (item.promptData.explanation?.trim()) {
        lines.push(`**Explanation:** ${item.promptData.explanation.trim()}`);
      }

      if (item.rubric && item.rubric.length > 0) {
        lines.push("**Rubric:**");
        for (const r of item.rubric) {
          lines.push(
            `- (${r.weight}pt) ${r.criterion}: ${r.expectedKeyPoints.join("; ")}`,
          );
        }
      }
      lines.push("");
    }
  }

  return lines.join("\n").trim() + "\n";
}

/**
 * Parses Evalia Markdown question banks (`### Q1 [type]`), generic `Q:`/`A:` Markdown,
 * or Anki TSV `.txt` exports into PortablePracticeItems.
 */
export function parseMarkdownQuestionBank(rawText: string): PortablePracticeItem[] {
  const cleaned = rawText.replace(/^---[\s\S]*?---\s*/, "").trim();
  if (!cleaned) return [];

  const items: PortablePracticeItem[] = [];
  const lines = cleaned.split(/\r?\n/);

  let currentConcept = "General";
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    const h2 = line.match(/^##\s+(.+?)\s*$/);
    if (h2) {
      currentConcept = h2[1]!.trim();
      i++;
      continue;
    }

    // Evalia structured block: ### Q1 [single_choice]
    const qHeader = line.match(/^###\s+Q\d*\s*(?:\[([a-z_]+)\])?\s*(.*)$/i);
    if (qHeader) {
      const explicitType = qHeader[1]?.toLowerCase() as PortableItemType | undefined;
      const inlineQuestion = qHeader[2]?.trim() ?? "";
      i++;

      const blockLines: string[] = [];
      if (inlineQuestion) blockLines.push(inlineQuestion);
      while (i < lines.length && !/^#{2,3}\s+/.test(lines[i]!)) {
        blockLines.push(lines[i]!);
        i++;
      }

      const parsed = parseMarkdownQuestionBlock(blockLines, currentConcept, explicitType);
      if (parsed) items.push(parsed);
      continue;
    }

    // Simple Q: / A: pair convention
    const qPair = line.match(/^Q:\s*(.+)$/i);
    if (qPair) {
      const question = qPair[1]!.trim();
      i++;
      const answerLines: string[] = [];
      let explanation = "";
      while (i < lines.length && !/^Q:\s*/i.test(lines[i]!) && !/^##\s+/.test(lines[i]!)) {
        const cur = lines[i]!.trim();
        const ansMatch = cur.match(/^A:\s*(.+)$/i);
        const expMatch = cur.match(/^Explanation:\s*(.+)$/i);
        if (ansMatch) {
          answerLines.push(ansMatch[1]!.trim());
        } else if (expMatch) {
          explanation = expMatch[1]!.trim();
        } else if (cur && answerLines.length > 0) {
          answerLines.push(cur);
        }
        i++;
      }
      const answer = answerLines.join("\n").trim();
      if (question && answer) {
        items.push({
          conceptTitle: currentConcept,
          itemType: "flashcard",
          promptData: {
            question,
            answer,
            explanation: explanation || answer,
          },
          allowVariants: true,
        });
      }
      continue;
    }

    i++;
  }

  // Fallback: Tab-separated Anki plain-text export (`Front\tBack[\tTags]`)
  if (items.length === 0) {
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const cols = trimmed.split("\t");
      if (cols.length >= 2) {
        const front = cols[0]!.trim();
        const back = cols[1]!.trim();
        const tag = cols[2]?.trim().split(/\s+/)[0];
        if (front && back) {
          items.push({
            conceptTitle: tag?.replace(/^evalia::/i, "") || "Imported Deck",
            itemType: "flashcard",
            promptData: {
              question: front,
              answer: back,
              explanation: back,
            },
            allowVariants: true,
          });
        }
      }
    }
  }

  return items;
}

function parseMarkdownQuestionBlock(
  blockLines: string[],
  conceptTitle: string,
  explicitType?: PortableItemType,
): PortablePracticeItem | null {
  const questionLines: string[] = [];
  const options: Array<{ id: string; text: string }> = [];
  const correctOptionIds: string[] = [];
  const rubric: PortableRubricCriterion[] = [];
  let answer = "";
  let explanation = "";
  let inRubric = false;

  for (const rawLine of blockLines) {
    const trimmed = rawLine.trim();

    if (/^\*\*Rubric:\*\*/i.test(trimmed)) {
      inRubric = true;
      continue;
    }

    if (inRubric) {
      const rMatch = trimmed.match(/^-\s*\((\d+(?:\.\d+)?)pt\)\s*([^:]+):\s*(.*)$/i);
      if (rMatch) {
        rubric.push({
          id: `r-${rubric.length + 1}`,
          weight: Number(rMatch[1]) || 1,
          criterion: rMatch[2]!.trim(),
          expectedKeyPoints: rMatch[3]!
            .split(/[;；]/)
            .map((s) => s.trim())
            .filter(Boolean),
        });
        continue;
      }
      if (!trimmed) {
        inRubric = false;
      }
      continue;
    }

    const optMatch = trimmed.match(/^-\s*\[([ xX])\]\s*(?:\(([A-Za-z0-9]+)\)\s*)?(.+)$/);
    if (optMatch) {
      const isChecked = optMatch[1]!.toLowerCase() === "x";
      const id = optMatch[2] || String.fromCharCode(65 + options.length);
      const text = optMatch[3]!.trim();
      options.push({ id, text });
      if (isChecked) correctOptionIds.push(id);
      continue;
    }

    const ansMatch = trimmed.match(/^(?:\*\*Answer:\*\*|Answer:)\s*(.+)$/i);
    if (ansMatch) {
      answer = ansMatch[1]!.trim();
      continue;
    }

    const expMatch = trimmed.match(/^(?:\*\*Explanation:\*\*|Explanation:)\s*(.+)$/i);
    if (expMatch) {
      explanation = expMatch[1]!.trim();
      continue;
    }

    if (options.length === 0 && !answer && !explanation) {
      questionLines.push(rawLine);
    }
  }

  const question = questionLines.join("\n").trim();
  if (!question) return null;

  let itemType: PortableItemType =
    explicitType && VALID_ITEM_TYPES.has(explicitType) ? explicitType : "flashcard";

  if (!explicitType) {
    if (options.length > 0) {
      itemType = correctOptionIds.length > 1 ? "multiple_choice" : "single_choice";
    } else if (rubric.length > 0) {
      itemType = "short_answer";
    } else if (question.includes("____")) {
      itemType = "fill_blank";
    }
  }

  const acceptedAnswers =
    itemType === "fill_blank" && answer
      ? answer
          .split("|")
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;

  return {
    conceptTitle,
    itemType,
    promptData: {
      question,
      options: options.length > 0 ? options : undefined,
      correctOptionIds: correctOptionIds.length > 0 ? correctOptionIds : undefined,
      answer: answer || undefined,
      acceptedAnswers,
      explanation: explanation || answer || "",
    },
    rubric: rubric.length > 0 ? rubric : null,
    allowVariants: true,
  };
}
