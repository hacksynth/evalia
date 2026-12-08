import assert from "node:assert/strict";
import test from "node:test";
import {
  BUILTIN_COMMUNITY_TEMPLATES,
  buildCatConceptBreakdown,
  buildOidcDiscoveryUrl,
  buildSanitizedTemplateBundle,
  createInitialFsrsCard,
  estimateCatAbility,
  estimateItemDifficultyB,
  generateShareSlug,
  irtFisherInformation,
  irtProbability,
  isEmailDomainAllowed,
  normalizeOfflineReviewBatch,
  parseCommunityTemplateJson,
  parseEnvOidcProvider,
  parseOidcScopes,
  planNextCatItem,
  replayOfflineReviewsOnCard,
  sanitizeOidcProviderId,
  validateOidcDiscoveryDocument,
} from "../src/index.ts";

test("CAT 2PL IRT EAP estimation increases theta on correct answers, decreases on wrong, and reduces SE", () => {
  const initial = estimateCatAbility([]);
  assert.equal(initial.theta, 0);
  assert.equal(initial.standardError, 1);

  const afterRight = estimateCatAbility([
    { conceptNodeId: "c1", difficultyB: 0, scoreRatio: 1 },
    { conceptNodeId: "c2", difficultyB: 0.6, scoreRatio: 1 },
    { conceptNodeId: "c3", difficultyB: 1.1, scoreRatio: 1 },
  ]);
  assert.ok(afterRight.theta > 0.9, `expected positive theta, got ${afterRight.theta}`);
  assert.ok(afterRight.standardError < initial.standardError);
  assert.ok(afterRight.abilityScore > 70);

  const afterWrong = estimateCatAbility([
    { conceptNodeId: "c1", difficultyB: 0, scoreRatio: 0 },
    { conceptNodeId: "c2", difficultyB: -0.7, scoreRatio: 0 },
  ]);
  assert.ok(afterWrong.theta < -0.7, `expected negative theta, got ${afterWrong.theta}`);
  assert.ok(afterWrong.abilityScore < 35);

  // Fisher info peaks when theta === difficultyB
  const infoPeak = irtFisherInformation(0.5, 0.5, 1.2);
  const infoFar = irtFisherInformation(0.5, 2.0, 1.2);
  assert.ok(infoPeak > infoFar);
  assert.ok(Math.abs(irtProbability(0.5, 0.5, 1.2) - 0.5) < 1e-6);
});

test("CAT next-item selection balances concept coverage and triggers stopping criteria", () => {
  const concepts = [
    { id: "c1", title: "Attention" },
    { id: "c2", title: "RoPE" },
    { id: "c3", title: "KV Cache" },
  ];

  const step1 = planNextCatItem({
    concepts,
    observations: [],
    config: { minQuestions: 4, maxQuestions: 10, seThreshold: 0.4 },
  });
  assert.equal(step1.shouldStop, false);
  assert.equal(step1.targetConceptNodeId, "c1");

  const step2 = planNextCatItem({
    concepts,
    observations: [{ conceptNodeId: "c1", difficultyB: 0, scoreRatio: 1 }],
    config: { minQuestions: 4, maxQuestions: 10, seThreshold: 0.4 },
  });
  assert.equal(step2.shouldStop, false);
  assert.notEqual(step2.targetConceptNodeId, "c1");
  assert.ok(step2.targetDifficultyB > 0);

  const stoppedByMax = planNextCatItem({
    concepts,
    observations: [
      { conceptNodeId: "c1", difficultyB: 0, scoreRatio: 1 },
      { conceptNodeId: "c2", difficultyB: 0.5, scoreRatio: 0 },
      { conceptNodeId: "c3", difficultyB: 0, scoreRatio: 1 },
      { conceptNodeId: "c1", difficultyB: 0.4, scoreRatio: 1 },
    ],
    config: { minQuestions: 2, maxQuestions: 4, seThreshold: 0.2 },
  });
  assert.equal(stoppedByMax.shouldStop, true);
  assert.equal(stoppedByMax.stopReason, "max_questions");

  const breakdown = buildCatConceptBreakdown(concepts, [
    { conceptNodeId: "c1", difficultyB: 0.3, scoreRatio: 1 },
    { conceptNodeId: "c2", difficultyB: -0.5, scoreRatio: 0 },
  ]);
  assert.equal(breakdown.length, 3);
  const c1 = breakdown.find((b) => b.conceptNodeId === "c1")!;
  const c2 = breakdown.find((b) => b.conceptNodeId === "c2")!;
  const c3 = breakdown.find((b) => b.conceptNodeId === "c3")!;
  assert.ok(c1.estimatedMastery > c2.estimatedMastery);
  assert.equal(c2.recommendedStatus, "at_risk");
  assert.equal(c3.recommendedStatus, "unstarted");

  assert.ok(estimateItemDifficultyB({ fsrsDifficulty: 8.5, reps: 4, lapses: 2, itemType: "short_answer" }) > 0.5);
});

test("Community templates and read-only share bundles sanitize and round-trip cleanly", () => {
  assert.ok(BUILTIN_COMMUNITY_TEMPLATES.length >= 4);
  for (const tpl of BUILTIN_COMMUNITY_TEMPLATES) {
    const reparsed = parseCommunityTemplateJson(JSON.stringify(tpl));
    assert.equal(reparsed.schemaVersion, "evalia.template.v1");
    assert.equal(reparsed.title, tpl.title);
    assert.ok(reparsed.conceptNodes.length >= 2);
    assert.ok(reparsed.practiceItems.length >= 2);
  }

  const deckBundle = buildSanitizedTemplateBundle({
    templateId: "share-1",
    shareType: "deck",
    title: "Algorithms Deck",
    language: "en",
    authorName: "Alice",
    includeLessons: false,
    includePractice: true,
    conceptNodes: [
      {
        id: "n1",
        parentId: null,
        orderIndex: 0,
        depth: 0,
        title: "Dynamic Programming",
        summary: "Optimal substructure",
        learningObjectives: ["Write state transitions"],
        lessonMarkdown: "# Secret personal notes",
      },
    ],
    practiceItems: [
      {
        conceptNodeId: "n1",
        itemType: "flashcard",
        promptData: { question: "What is memoization?", answer: "Top-down caching", explanation: "Avoids recomputation" },
        rubric: null,
        allowVariants: true,
      },
    ],
  });

  // Lessons should be stripped when includeLessons=false
  assert.equal(deckBundle.conceptNodes[0]?.lessonMarkdown, null);
  assert.equal(deckBundle.practiceItems.length, 1);

  const slug = generateShareSlug("Transformer & LLM Architecture!", "Ab12Cd34");
  assert.match(slug, /^transformer-llm-architecture-ab12cd34$/);
});

test("Offline review batch deduplicates, sorts chronologically, and replays FSRS deterministically", () => {
  const initial = createInitialFsrsCard(new Date("2026-12-01T00:00:00.000Z"));
  const batch = normalizeOfflineReviewBatch([
    {
      clientReviewId: "rev-2",
      practiceItemId: "item-1",
      rating: 4,
      reviewMode: "exact",
      renderedPrompt: { question: "Q", explanation: "E" },
      userAnswer: "A",
      isCorrect: true,
      durationMs: 3200,
      reviewedAt: "2026-12-03T10:00:00.000Z",
    },
    {
      clientReviewId: "rev-1",
      practiceItemId: "item-1",
      rating: 3,
      reviewMode: "exact",
      renderedPrompt: { question: "Q", explanation: "E" },
      userAnswer: "A",
      isCorrect: true,
      durationMs: 4100,
      reviewedAt: "2026-12-01T10:00:00.000Z",
    },
    {
      // duplicate clientReviewId should be dropped
      clientReviewId: "rev-1",
      practiceItemId: "item-1",
      rating: 1,
      reviewMode: "exact",
      renderedPrompt: { question: "Q", explanation: "E" },
      userAnswer: "wrong",
      isCorrect: false,
      durationMs: 1000,
      reviewedAt: "2026-12-01T10:00:00.000Z",
    },
  ]);

  assert.equal(batch.length, 2);
  assert.equal(batch[0]?.clientReviewId, "rev-1");
  assert.equal(batch[1]?.clientReviewId, "rev-2");

  const replayed = replayOfflineReviewsOnCard(initial, batch);
  assert.equal(replayed.transitions.length, 2);
  assert.equal(replayed.finalCard.reps, 2);
  assert.ok(replayed.finalCard.stability > 0);
  assert.equal(replayed.nextPreviews.length, 4);
});

test("Enterprise/Campus OIDC helpers normalize discovery URLs, scopes, domains, and env config", () => {
  assert.equal(
    buildOidcDiscoveryUrl("https://sso.university.edu/realms/campus/"),
    "https://sso.university.edu/realms/campus/.well-known/openid-configuration",
  );
  assert.equal(
    buildOidcDiscoveryUrl("https://sso.university.edu/.well-known/openid-configuration"),
    "https://sso.university.edu/.well-known/openid-configuration",
  );

  assert.deepEqual(parseOidcScopes("profile email"), ["openid", "profile", "email"]);
  assert.equal(isEmailDomainAllowed("alice@cs.stanford.edu", ["stanford.edu"]), true);
  assert.equal(isEmailDomainAllowed("alice@gmail.com", ["stanford.edu"]), false);
  assert.equal(isEmailDomainAllowed("anyone@anywhere.org", []), true);

  assert.equal(sanitizeOidcProviderId("Campus Keycloak!"), "campus-keycloak");
  assert.throws(() => sanitizeOidcProviderId("github"));

  const doc = validateOidcDiscoveryDocument({
    issuer: "https://idp.example.edu",
    authorization_endpoint: "https://idp.example.edu/authorize",
    token_endpoint: "https://idp.example.edu/token",
    jwks_uri: "https://idp.example.edu/jwks",
  });
  assert.equal(doc.issuer, "https://idp.example.edu");

  const envCfg = parseEnvOidcProvider({
    EVALIA_OIDC_ENABLED: "true",
    EVALIA_OIDC_PROVIDER_ID: "campus-sso",
    EVALIA_OIDC_NAME: "University SSO",
    EVALIA_OIDC_ISSUER: "https://auth.univ.edu/realms/main",
    EVALIA_OIDC_CLIENT_ID: "evalia-web",
    EVALIA_OIDC_CLIENT_SECRET: "secret-123",
    EVALIA_OIDC_ALLOWED_DOMAINS: "univ.edu, alumni.univ.edu",
  });
  assert.ok(envCfg);
  assert.equal(envCfg.providerId, "campus-sso");
  assert.equal(envCfg.discoveryUrl, "https://auth.univ.edu/realms/main/.well-known/openid-configuration");
  assert.deepEqual(envCfg.allowedDomains, ["univ.edu", "alumni.univ.edu"]);
});
