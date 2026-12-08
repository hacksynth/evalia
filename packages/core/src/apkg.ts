import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { PortablePracticeItem } from "./interop.ts";
import { createZipArchive, readZipArchive } from "./zip.ts";

const FIELD_SEPARATOR = "\x1f";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br>");
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(div|p|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function slugTag(input: string): string {
  return input
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^\p{L}\p{N}_:-]/gu, "")
    .slice(0, 64);
}

function computeAnkiFieldChecksum(firstField: string): number {
  const plain = htmlToPlainText(firstField);
  const digest = createHash("sha1").update(plain, "utf8").digest("hex");
  return Number.parseInt(digest.slice(0, 8), 16);
}

function formatItemForAnki(item: PortablePracticeItem): { front: string; back: string } {
  const pd = item.promptData;
  const frontParts = [escapeHtml(pd.question)];

  if (pd.options && pd.options.length > 0) {
    const opts = pd.options
      .map((o) => `<li><strong>${escapeHtml(o.id)}.</strong> ${escapeHtml(o.text)}</li>`)
      .join("");
    frontParts.push(`<ol style="list-style:none;padding-left:0;">${opts}</ol>`);
  }

  const backParts: string[] = [];
  if (pd.correctOptionIds && pd.correctOptionIds.length > 0) {
    backParts.push(`<div><strong>Answer:</strong> ${escapeHtml(pd.correctOptionIds.join(", "))}</div>`);
  } else if (pd.acceptedAnswers && pd.acceptedAnswers.length > 0) {
    backParts.push(`<div><strong>Answer:</strong> ${escapeHtml(pd.acceptedAnswers.join(" / "))}</div>`);
  } else if (pd.answer) {
    backParts.push(`<div>${escapeHtml(pd.answer)}</div>`);
  }

  if (pd.explanation && pd.explanation !== pd.answer) {
    backParts.push(`<div style="margin-top:8px;">${escapeHtml(pd.explanation)}</div>`);
  }

  if (item.rubric && item.rubric.length > 0) {
    const criteria = item.rubric
      .map(
        (r) =>
          `<li><strong>${escapeHtml(r.criterion)} (${r.weight}pt):</strong> ${escapeHtml(
            r.expectedKeyPoints.join("; "),
          )}</li>`,
      )
      .join("");
    backParts.push(`<div style="margin-top:8px;"><strong>Rubric:</strong><ul>${criteria}</ul></div>`);
  }

  return {
    front: frontParts.join("<br>"),
    back: backParts.join("") || escapeHtml(pd.explanation || ""),
  };
}

/**
 * Exports Evalia practice items into a standards-compliant Anki `.apkg` archive.
 */
export function exportAnkiApkg(params: {
  deckName: string;
  items: PortablePracticeItem[];
}): Buffer {
  const workDir = mkdtempSync(path.join(tmpdir(), "evalia-apkg-export-"));
  const dbPath = path.join(workDir, "collection.anki2");

  try {
    const db = new DatabaseSync(dbPath);
    try {
      db.exec(`
        CREATE TABLE col (
          id integer primary key,
          crt integer not null,
          mod integer not null,
          scm integer not null,
          ver integer not null,
          dty integer not null,
          usn integer not null,
          ls integer not null,
          conf text not null,
          models text not null,
          decks text not null,
          dconf text not null,
          tags text not null
        );
        CREATE TABLE notes (
          id integer primary key,
          guid text not null,
          mid integer not null,
          mod integer not null,
          usn integer not null,
          tags text not null,
          flds text not null,
          sfld integer not null,
          csum integer not null,
          flags integer not null,
          data text not null
        );
        CREATE TABLE cards (
          id integer primary key,
          nid integer not null,
          did integer not null,
          ord integer not null,
          mod integer not null,
          usn integer not null,
          type integer not null,
          queue integer not null,
          due integer not null,
          ivl integer not null,
          factor integer not null,
          reps integer not null,
          lapses integer not null,
          left integer not null,
          odue integer not null,
          odid integer not null,
          flags integer not null,
          data text not null
        );
        CREATE TABLE revlog (
          id integer primary key,
          cid integer not null,
          usn integer not null,
          ease integer not null,
          ivl integer not null,
          lastIvl integer not null,
          factor integer not null,
          time integer not null,
          type integer not null
        );
        CREATE TABLE graves (
          usn integer not null,
          oid integer not null,
          type integer not null
        );
      `);

      const nowMs = Date.now();
      const nowSec = Math.floor(nowMs / 1000);
      const modelId = 1700000000001;
      const deckId = 1700000000002;
      const deckName = params.deckName.trim() || "Evalia Export";

      const models = {
        [String(modelId)]: {
          id: modelId,
          name: "Evalia Basic",
          type: 0,
          mod: nowSec,
          usn: -1,
          sortf: 0,
          did: deckId,
          tmpls: [
            {
              name: "Card 1",
              ord: 0,
              qfmt: "{{Front}}",
              afmt: "{{FrontSide}}<hr id=answer>{{Back}}",
              bqfmt: "",
              bafmt: "",
              did: null,
            },
          ],
          flds: [
            { name: "Front", ord: 0, sticky: false, rtl: false, font: "Arial", size: 18 },
            { name: "Back", ord: 1, sticky: false, rtl: false, font: "Arial", size: 18 },
          ],
          css: ".card { font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 18px; color: #171717; background-color: #ffffff; line-height: 1.5; }",
        },
      };

      const decks = {
        "1": {
          id: 1,
          name: "Default",
          mod: nowSec,
          usn: -1,
          desc: "",
          dyn: 0,
          conf: 1,
        },
        [String(deckId)]: {
          id: deckId,
          name: deckName,
          mod: nowSec,
          usn: -1,
          desc: "Exported from Evalia",
          dyn: 0,
          conf: 1,
        },
      };

      const dconf = {
        "1": {
          id: 1,
          name: "Default",
          replayq: true,
          lapse: { delays: [10], mult: 0, minInt: 1, leechFails: 8, leechAction: 0 },
          rev: { perDay: 200, ease4: 1.3, fuzz: 0.05, minSpace: 1, ivlFct: 1, maxIvl: 36500 },
          new: { perDay: 20, delays: [1, 10], ints: [1, 4, 7], initialFactor: 2500, order: 1 },
          maxTaken: 60,
          timer: 0,
          autoplay: true,
          mod: nowSec,
          usn: -1,
        },
      };

      const conf = {
        activeDecks: [deckId],
        curDeck: deckId,
        newSpread: 0,
        collapseTime: 1200,
        timeLim: 0,
        estTimes: true,
        dueCounts: true,
        curModel: String(modelId),
        nextPos: params.items.length + 1,
        sortType: "noteFld",
        sortBackwards: false,
        addToCur: true,
      };

      db.prepare(
        `INSERT INTO col (id, crt, mod, scm, ver, dty, usn, ls, conf, models, decks, dconf, tags)
         VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, '{}')`,
      ).run(
        nowSec,
        nowMs,
        nowMs,
        JSON.stringify(conf),
        JSON.stringify(models),
        JSON.stringify(decks),
        JSON.stringify(dconf),
      );

      const insertNote = db.prepare(
        `INSERT INTO notes (id, guid, mid, mod, usn, tags, flds, sfld, csum, flags, data)
         VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, 0, '')`,
      );
      const insertCard = db.prepare(
        `INSERT INTO cards (id, nid, did, ord, mod, usn, type, queue, due, ivl, factor, reps, lapses, left, odue, odid, flags, data)
         VALUES (?, ?, ?, 0, ?, -1, 0, 0, ?, 0, 2500, 0, 0, 0, 0, 0, 0, '')`,
      );

      params.items.forEach((item, index) => {
        const noteId = nowMs + index * 2 + 1;
        const cardId = nowMs + index * 2 + 2;
        const { front, back } = formatItemForAnki(item);
        const flds = `${front}${FIELD_SEPARATOR}${back}`;
        const sfld = htmlToPlainText(front).slice(0, 120);
        const csum = computeAnkiFieldChecksum(front);
        const guid = createHash("sha1")
          .update(`${deckName}:${index}:${front}`)
          .digest("base64url")
          .slice(0, 10);

        const tagTokens: string[] = [];
        if (item.conceptTitle) {
          const slug = slugTag(item.conceptTitle);
          if (slug) tagTokens.push(`evalia::${slug}`);
        }
        tagTokens.push(`evalia_type::${item.itemType}`);
        const tagsStr = ` ${tagTokens.join(" ")} `;

        insertNote.run(noteId, guid, modelId, nowSec, tagsStr, flds, sfld, csum);
        insertCard.run(cardId, noteId, deckId, nowSec, index + 1);
      });
    } finally {
      db.close();
    }

    const sqliteBytes = readFileSync(dbPath);
    return createZipArchive([
      { name: "collection.anki2", data: sqliteBytes, compress: true },
      { name: "media", data: "{}", compress: true },
    ]);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/**
 * Imports cards from an Anki `.apkg` archive into Evalia PortablePracticeItems.
 */
export function importAnkiApkg(apkgBuffer: Buffer): {
  deckName: string;
  items: PortablePracticeItem[];
} {
  const entries = readZipArchive(apkgBuffer);
  const sqliteHeader = Buffer.from("SQLite format 3\0", "utf8");

  const dbEntry =
    entries.find(
      (e) =>
        e.name === "collection.anki21" &&
        e.data.subarray(0, 16).equals(sqliteHeader),
    ) ??
    entries.find(
      (e) =>
        e.name === "collection.anki2" &&
        e.data.subarray(0, 16).equals(sqliteHeader),
    );

  if (!dbEntry) {
    throw new Error(
      "Could not find an uncompressed Anki SQLite collection (collection.anki2 or collection.anki21) in this .apkg archive. If exported with Anki's zstd-only format (.anki21b), re-export with 'Support older Anki versions' enabled.",
    );
  }

  const workDir = mkdtempSync(path.join(tmpdir(), "evalia-apkg-import-"));
  const dbPath = path.join(workDir, "collection.anki2");

  try {
    writeFileSync(dbPath, dbEntry.data);
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      let deckName = "Anki Import";
      try {
        const colRow = db.prepare("SELECT decks FROM col LIMIT 1").get() as
          | { decks?: string }
          | undefined;
        if (colRow?.decks) {
          const decksObj = JSON.parse(colRow.decks) as Record<string, { name?: string }>;
          const nonDefault = Object.values(decksObj).find(
            (d) => d.name && d.name !== "Default",
          );
          if (nonDefault?.name) deckName = nonDefault.name;
        }
      } catch {
        // Ignore deck metadata read issues
      }

      const noteRows = db.prepare("SELECT flds, tags FROM notes").all() as Array<{
        flds: string;
        tags: string;
      }>;

      const items: PortablePracticeItem[] = [];
      for (const row of noteRows) {
        const fields = String(row.flds ?? "").split(FIELD_SEPARATOR);
        const rawFront = htmlToPlainText(fields[0] ?? "");
        const rawBack = htmlToPlainText(fields[1] ?? "");
        const extra = fields
          .slice(2)
          .map(htmlToPlainText)
          .filter(Boolean)
          .join("\n\n");

        if (!rawFront) continue;

        const tags = String(row.tags ?? "")
          .trim()
          .split(/\s+/)
          .filter(Boolean);

        const evaliaTag = tags.find((t) => t.startsWith("evalia::"));
        const conceptTitle = evaliaTag
          ? evaliaTag.replace(/^evalia::/, "").replace(/_/g, " ")
          : tags.find((t) => !t.startsWith("evalia_type::"))?.replace(/_/g, " ") || deckName;

        // Detect Anki Cloze deletions: {{c1::answer}} or {{c1::answer::hint}}
        const clozeMatches = [...rawFront.matchAll(/\{\{c\d+::([^:}]+)(?:::([^}]+))?\}\}/gi)];
        if (clozeMatches.length > 0) {
          const acceptedAnswers = clozeMatches.map((m) => m[1]!.trim()).filter(Boolean);
          const question = rawFront.replace(/\{\{c\d+::([^:}]+)(?:::([^}]+))?\}\}/gi, "____");
          const explanation = [rawBack, extra].filter(Boolean).join("\n\n") || acceptedAnswers.join(", ");
          items.push({
            conceptTitle,
            itemType: "fill_blank",
            promptData: {
              question,
              answer: acceptedAnswers[0],
              acceptedAnswers,
              explanation,
            },
            allowVariants: true,
            tags,
          });
          continue;
        }

        const answer = rawBack || extra || "(See notes)";
        const explanation = extra ? `${answer}\n\n${extra}` : answer;
        items.push({
          conceptTitle,
          itemType: "flashcard",
          promptData: {
            question: rawFront,
            answer,
            explanation,
          },
          allowVariants: true,
          tags,
        });
      }

      return { deckName, items };
    } finally {
      db.close();
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}
