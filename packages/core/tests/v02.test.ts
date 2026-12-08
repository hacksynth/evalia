import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  computeExamTrendSeries,
  computeForgettingCurveForecast,
  computeReviewHeatmap,
  createInitialFsrsCard,
  createZipArchive,
  exportAnkiApkg,
  exportSubjectToMarkdown,
  importAnkiApkg,
  LocalStorageAdapter,
  parseMarkdownQuestionBank,
  parseQuestionBankJson,
  parseSubjectBackupJson,
  type PortablePracticeItem,
  readZipArchive,
  S3StorageAdapter,
  schedulePracticeReview,
  serializeQuestionBankJson,
  serializeSubjectBackupJson,
  signAwsV4Request,
} from "../src/index.ts";

test("LocalStorageAdapter round-trips objects and blocks path traversal", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "evalia-local-storage-"));
  try {
    const adapter = new LocalStorageAdapter({ rootDir: dir });
    const payload = Buffer.from("Hello Evalia v0.2!", "utf8");

    await adapter.putObject("user-1/subj-1/notes.md", payload, "text/markdown");
    const fetched = await adapter.getObject("user-1/subj-1/notes.md");
    assert.deepEqual(fetched, payload);

    const health = await adapter.checkHealth();
    assert.equal(health.ok, true);
    assert.equal(health.driver, "local");

    await assert.rejects(
      () => adapter.putObject("../../etc/passwd", payload),
      /path traversal/i,
    );

    await adapter.deleteObject("user-1/subj-1/notes.md");
    await assert.rejects(() => adapter.getObject("user-1/subj-1/notes.md"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("S3StorageAdapter signs AWS SigV4 requests and round-trips against S3-compatible endpoint", async () => {
  const store = new Map<string, Buffer>();
  let lastAuthHeader = "";

  const server = http.createServer(async (req, res) => {
    lastAuthHeader = String(req.headers.authorization ?? "");
    const urlPath = req.url ?? "/";

    if (req.method === "HEAD") {
      res.writeHead(200);
      res.end();
      return;
    }

    if (req.method === "PUT") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.from(chunk));
      }
      store.set(urlPath, Buffer.concat(chunks));
      res.writeHead(200);
      res.end();
      return;
    }

    if (req.method === "GET") {
      const data = store.get(urlPath);
      if (!data) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      res.end(data);
      return;
    }

    if (req.method === "DELETE") {
      store.delete(urlPath);
      res.writeHead(204);
      res.end();
      return;
    }

    res.writeHead(405);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");

  try {
    const endpoint = `http://127.0.0.1:${address.port}`;
    const adapter = new S3StorageAdapter({
      bucket: "evalia-uploads",
      region: "auto",
      endpoint,
      accessKeyId: "AKIA_TEST_KEY",
      secretAccessKey: "SECRET_TEST_KEY",
      forcePathStyle: true,
      keyPrefix: "prod",
    });

    // Verify deterministic SigV4 signature structure
    const signed = signAwsV4Request({
      method: "PUT",
      url: new URL(`${endpoint}/evalia-uploads/prod/doc.pdf`),
      region: "auto",
      accessKeyId: "AKIA_TEST_KEY",
      secretAccessKey: "SECRET_TEST_KEY",
      payload: Buffer.from("pdf-bytes"),
      contentType: "application/pdf",
      now: new Date("2026-01-15T12:00:00.000Z"),
    });
    assert.match(
      signed.headers.authorization!,
      /^AWS4-HMAC-SHA256 Credential=AKIA_TEST_KEY\/20260115\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );

    const health = await adapter.checkHealth();
    assert.equal(health.ok, true);
    assert.equal(health.driver, "s3");

    const data = Buffer.from("S3 / R2 / MinIO object content", "utf8");
    await adapter.putObject("u1/s1/sample.txt", data, "text/plain");
    assert.match(lastAuthHeader, /^AWS4-HMAC-SHA256 Credential=AKIA_TEST_KEY\//);

    const readBack = await adapter.getObject("u1/s1/sample.txt");
    assert.deepEqual(readBack, data);

    await adapter.deleteObject("u1/s1/sample.txt");
    await assert.rejects(() => adapter.getObject("u1/s1/sample.txt"), /404/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("ZIP archive writer and reader round-trip UTF-8 filenames and binary payloads", () => {
  const archive = createZipArchive([
    { name: "hello.txt", data: "Hello Evalia!" },
    { name: "中文/notes.md", data: "# 线性代数\n\n$Ax = \\lambda x$" },
    { name: "empty.bin", data: Buffer.alloc(0), compress: false },
  ]);

  const extracted = readZipArchive(archive);
  assert.equal(extracted.length, 3);
  assert.equal(extracted[0]!.name, "hello.txt");
  assert.equal(extracted[0]!.data.toString("utf8"), "Hello Evalia!");
  assert.equal(extracted[1]!.name, "中文/notes.md");
  assert.ok(extracted[1]!.data.toString("utf8").includes("线性代数"));
  assert.equal(extracted[2]!.data.length, 0);
});

test("Anki .apkg export and import round-trip cards, concept tags, and Cloze deletions", () => {
  const sampleItems: PortablePracticeItem[] = [
    {
      conceptTitle: "Eigenvalues",
      itemType: "flashcard",
      promptData: {
        question: "What is the characteristic polynomial of matrix A?",
        answer: "det(A - λI) = 0",
        explanation: "Roots of det(A - λI) = 0 are the eigenvalues of A.",
      },
    },
    {
      conceptTitle: "Probability",
      itemType: "single_choice",
      promptData: {
        question: "Which rule computes P(A|B) from P(B|A)?",
        options: [
          { id: "A", text: "Bayes' Theorem" },
          { id: "B", text: "Central Limit Theorem" },
        ],
        correctOptionIds: ["A"],
        explanation: "Bayes' theorem relates conditional probabilities.",
      },
    },
    {
      conceptTitle: "Cloze Test",
      itemType: "flashcard",
      promptData: {
        question: "The capital of France is {{c1::Paris}}.",
        answer: "Paris",
        explanation: "European geography.",
      },
    },
  ];

  const apkg = exportAnkiApkg({
    deckName: "Linear Algebra & Stats",
    items: sampleItems,
  });
  assert.ok(apkg.length > 200);

  const imported = importAnkiApkg(apkg);
  assert.equal(imported.deckName, "Linear Algebra & Stats");
  assert.equal(imported.items.length, 3);
  assert.equal(imported.items[0]!.conceptTitle, "Eigenvalues");
  assert.ok(imported.items[0]!.promptData.question.includes("characteristic polynomial"));
  assert.ok(imported.items[1]!.promptData.question.includes("Bayes' Theorem"));

  // Cloze card should be auto-detected as fill_blank
  assert.equal(imported.items[2]!.itemType, "fill_blank");
  assert.equal(imported.items[2]!.promptData.question, "The capital of France is ____.");
  assert.deepEqual(imported.items[2]!.promptData.acceptedAnswers, ["Paris"]);
});

test("Markdown, JSON Question Bank, and Full Subject Backup codecs round-trip cleanly", () => {
  const items: PortablePracticeItem[] = [
    {
      conceptTitle: "CAP Theorem",
      itemType: "single_choice",
      promptData: {
        question: "Under a network partition, a distributed datastore must choose between:",
        options: [
          { id: "A", text: "Consistency and Availability" },
          { id: "B", text: "Latency and Durability" },
        ],
        correctOptionIds: ["A"],
        explanation: "CAP states C and A cannot both be guaranteed under P.",
      },
    },
    {
      conceptTitle: "CAP Theorem",
      itemType: "short_answer",
      promptData: {
        question: "Explain Raft leader election.",
        answer: "Followers time out, become candidates, and request votes for a new term.",
        explanation: "Majority quorum prevents split-brain.",
      },
      rubric: [
        {
          id: "r-1",
          criterion: "Quorum requirement",
          weight: 3,
          expectedKeyPoints: ["majority votes", "single leader per term"],
        },
      ],
    },
  ];

  const md = exportSubjectToMarkdown({
    subjectTitle: "Distributed Systems",
    language: "en",
    items,
  });
  const parsedMd = parseMarkdownQuestionBank(md);
  assert.equal(parsedMd.length, 2);
  assert.equal(parsedMd[0]!.itemType, "single_choice");
  assert.deepEqual(parsedMd[0]!.promptData.correctOptionIds, ["A"]);
  assert.equal(parsedMd[1]!.itemType, "short_answer");
  assert.equal(parsedMd[1]!.rubric?.[0]?.weight, 3);

  const qbankJson = serializeQuestionBankJson({
    subjectTitle: "Distributed Systems",
    language: "en",
    items,
  });
  const parsedQbank = parseQuestionBankJson(qbankJson);
  assert.equal(parsedQbank.items.length, 2);

  const backupJson = serializeSubjectBackupJson({
    schemaVersion: "evalia.backup.v1",
    exportedAt: "2026-01-15T00:00:00.000Z",
    subject: {
      title: "Distributed Systems",
      description: "Core consensus & replication",
      goalPrompt: null,
      language: "en",
    },
    conceptNodes: [
      {
        id: "node-1",
        parentId: null,
        orderIndex: 0,
        depth: 0,
        title: "CAP Theorem",
        summary: "Tradeoffs under partitions",
        learningObjectives: ["Explain CAP"],
        lessonMarkdown: "# CAP",
        lessonStatus: "ready",
        masteryScore: 80,
        masteryStatus: "mastered",
      },
    ],
    practiceItems: [],
    practiceReviews: [],
    exams: [],
  });
  const parsedBackup = parseSubjectBackupJson(backupJson);
  assert.equal(parsedBackup.subject.title, "Distributed Systems");
  assert.equal(parsedBackup.conceptNodes.length, 1);
});

test("Learning analytics computes forgetting forecast, review heatmap streaks, and exam trends", () => {
  const now = new Date("2026-03-10T12:00:00.000Z");
  const baseCard = createInitialFsrsCard(new Date("2026-03-08T12:00:00.000Z"));
  const reviewedCard = schedulePracticeReview(baseCard, 3, new Date("2026-03-09T12:00:00.000Z"));
  const newCard = createInitialFsrsCard(now);

  const forecast = computeForgettingCurveForecast([reviewedCard, newCard], now, 30);
  assert.equal(forecast.points.length, 31);
  assert.equal(forecast.reviewedCardCount, 1);
  assert.equal(forecast.totalCardCount, 2);
  assert.ok(
    forecast.currentAvgRetrievability >= forecast.projectedDay7Retrievability &&
      forecast.projectedDay7Retrievability >= forecast.projectedDay30Retrievability,
    "Projected retrievability should monotonically decay without reviews",
  );

  const heatmap = computeReviewHeatmap(
    [
      { reviewedAt: new Date("2026-03-08T10:00:00.000Z"), rating: 3 },
      { reviewedAt: new Date("2026-03-09T10:00:00.000Z"), rating: 1 },
      { reviewedAt: new Date("2026-03-09T11:00:00.000Z"), rating: 4 },
      { reviewedAt: new Date("2026-03-10T09:00:00.000Z"), rating: 3 },
    ],
    [reviewedCard, newCard],
    now,
    28,
    14,
  );
  assert.equal(heatmap.pastDays.length, 28);
  assert.equal(heatmap.upcomingDays.length, 14);
  assert.equal(heatmap.currentStreakDays, 3);
  assert.equal(heatmap.totalReviews30d, 4);
  assert.equal(heatmap.retentionRate30d, 75);

  const trends = computeExamTrendSeries([
    {
      id: "e1",
      title: "Midterm 1",
      subjectId: "s1",
      subjectTitle: "ML",
      submittedAt: new Date("2026-03-01T10:00:00.000Z"),
      percentageScore: 68,
      earnedPoints: 68,
      totalPoints: 100,
    },
    {
      id: "e2",
      title: "Midterm 2",
      subjectId: "s1",
      subjectTitle: "ML",
      submittedAt: new Date("2026-03-09T10:00:00.000Z"),
      percentageScore: 84,
      earnedPoints: 84,
      totalPoints: 100,
    },
  ]);
  assert.equal(trends.gradedCount, 2);
  assert.equal(trends.averageScore, 76);
  assert.equal(trends.bestScore, 84);
  assert.equal(trends.scoreDelta, 16);
});
