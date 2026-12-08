import type { PortableItemType, PortablePromptData, PortableRubricCriterion } from "./interop.ts";

export type TemplateDifficulty = "beginner" | "intermediate" | "advanced";

export interface TemplateConceptNode {
  id: string;
  parentId: string | null;
  orderIndex: number;
  depth: number;
  title: string;
  summary: string | null;
  learningObjectives: string[];
  lessonMarkdown: string | null;
}

export interface TemplatePracticeItem {
  conceptNodeId: string;
  itemType: PortableItemType;
  promptData: PortablePromptData;
  rubric: PortableRubricCriterion[] | null;
  allowVariants: boolean;
}

export interface EvaliaTemplateBundle {
  schemaVersion: "evalia.template.v1";
  templateId: string;
  exportedAt: string;
  shareType: "subject" | "deck";
  title: string;
  description: string;
  category: string;
  tags: string[];
  language: "en" | "zh-CN";
  difficulty: TemplateDifficulty;
  estimatedHours: number;
  authorName: string;
  goalPrompt: string | null;
  conceptNodes: TemplateConceptNode[];
  practiceItems: TemplatePracticeItem[];
}

export function generateShareSlug(title: string, randomSuffix: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const asciiBase = base.replace(/[^\x20-\x7e]/g, "").replace(/-+/g, "-").replace(/^-+|-+$/g, "");
  const prefix = asciiBase.length >= 3 ? asciiBase : "evalia-pack";
  return `${prefix}-${randomSuffix.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8)}`;
}

/**
 * Builds a sanitized, privacy-safe share/template snapshot from a subject, stripping
 * all personal user IDs, FSRS history, exam records, and private file storage keys.
 */
export function buildSanitizedTemplateBundle(params: {
  templateId: string;
  shareType: "subject" | "deck";
  title: string;
  description?: string | null;
  category?: string;
  tags?: string[];
  language: "en" | "zh-CN";
  difficulty?: TemplateDifficulty;
  estimatedHours?: number;
  authorName: string;
  goalPrompt?: string | null;
  includeLessons?: boolean;
  includePractice?: boolean;
  conceptNodes: Array<{
    id: string;
    parentId: string | null;
    orderIndex: number;
    depth: number;
    title: string;
    summary: string | null;
    learningObjectives: string[];
    lessonMarkdown: string | null;
  }>;
  practiceItems: Array<{
    conceptNodeId: string;
    itemType: PortableItemType;
    promptData: PortablePromptData;
    rubric: PortableRubricCriterion[] | null;
    allowVariants: boolean;
  }>;
}): EvaliaTemplateBundle {
  const includeLessons = params.includeLessons ?? params.shareType === "subject";
  const includePractice = params.includePractice ?? true;

  const nodes: TemplateConceptNode[] = params.conceptNodes.map((n) => ({
    id: n.id,
    parentId: n.parentId,
    orderIndex: n.orderIndex,
    depth: n.depth,
    title: n.title,
    summary: n.summary,
    learningObjectives: Array.isArray(n.learningObjectives) ? n.learningObjectives : [],
    lessonMarkdown: includeLessons ? n.lessonMarkdown : null,
  }));

  const validNodeIds = new Set(nodes.map((n) => n.id));
  const items: TemplatePracticeItem[] = includePractice
    ? params.practiceItems
        .filter((i) => validNodeIds.has(i.conceptNodeId))
        .map((i) => ({
          conceptNodeId: i.conceptNodeId,
          itemType: i.itemType,
          promptData: i.promptData,
          rubric: i.rubric ?? null,
          allowVariants: i.allowVariants,
        }))
    : [];

  return {
    schemaVersion: "evalia.template.v1",
    templateId: params.templateId,
    exportedAt: new Date().toISOString(),
    shareType: params.shareType,
    title: params.title,
    description: params.description?.trim() ?? "",
    category: params.category?.trim() || "General",
    tags: (params.tags ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 10),
    language: params.language,
    difficulty: params.difficulty ?? "intermediate",
    estimatedHours: Math.max(1, Math.min(200, Math.round(params.estimatedHours ?? 8))),
    authorName: params.authorName.trim() || "Evalia Community",
    goalPrompt: params.goalPrompt ?? null,
    conceptNodes: nodes,
    practiceItems: items,
  };
}

/**
 * Parses and validates an Evalia community template JSON string (`evalia.template.v1`).
 */
export function parseCommunityTemplateJson(raw: string): EvaliaTemplateBundle {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Invalid template JSON format");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Template payload must be a JSON object");
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== "evalia.template.v1") {
    throw new Error('Unsupported template schemaVersion; expected "evalia.template.v1"');
  }

  const title = typeof obj.title === "string" ? obj.title.trim() : "";
  if (!title) {
    throw new Error("Template title is required");
  }

  const rawNodes = Array.isArray(obj.conceptNodes) ? obj.conceptNodes : [];
  if (rawNodes.length === 0) {
    throw new Error("Template must contain at least one concept node");
  }

  const conceptNodes: TemplateConceptNode[] = rawNodes.map((rawNode, idx) => {
    const n = rawNode as Record<string, unknown>;
    const id = typeof n.id === "string" && n.id.trim() ? n.id.trim() : `node-${idx + 1}`;
    const nodeTitle = typeof n.title === "string" && n.title.trim() ? n.title.trim() : `Concept ${idx + 1}`;
    return {
      id,
      parentId: typeof n.parentId === "string" && n.parentId.trim() ? n.parentId.trim() : null,
      orderIndex: typeof n.orderIndex === "number" ? n.orderIndex : idx,
      depth: typeof n.depth === "number" ? n.depth : 0,
      title: nodeTitle,
      summary: typeof n.summary === "string" ? n.summary : null,
      learningObjectives: Array.isArray(n.learningObjectives)
        ? n.learningObjectives.filter((x): x is string => typeof x === "string")
        : [],
      lessonMarkdown: typeof n.lessonMarkdown === "string" ? n.lessonMarkdown : null,
    };
  });

  const validNodeIds = new Set(conceptNodes.map((n) => n.id));
  const fallbackNodeId = conceptNodes[0]!.id;
  const rawItems = Array.isArray(obj.practiceItems) ? obj.practiceItems : [];

  const validItemTypes = new Set<PortableItemType>([
    "flashcard",
    "single_choice",
    "multiple_choice",
    "fill_blank",
    "short_answer",
  ]);

  const practiceItems: TemplatePracticeItem[] = rawItems
    .map((rawItem): TemplatePracticeItem | null => {
      const item = rawItem as Record<string, unknown>;
      const itemType = validItemTypes.has(item.itemType as PortableItemType)
        ? (item.itemType as PortableItemType)
        : "flashcard";
      const promptData = item.promptData as PortablePromptData | undefined;
      if (!promptData || typeof promptData.question !== "string" || !promptData.question.trim()) {
        return null;
      }
      const rawNodeId = typeof item.conceptNodeId === "string" ? item.conceptNodeId : fallbackNodeId;
      const normalizedPrompt: PortablePromptData = {
        question: promptData.question,
        explanation: typeof promptData.explanation === "string" ? promptData.explanation : "",
        ...(promptData.options ? { options: promptData.options } : {}),
        ...(promptData.correctOptionIds ? { correctOptionIds: promptData.correctOptionIds } : {}),
        ...(promptData.answer !== undefined ? { answer: promptData.answer } : {}),
        ...(promptData.acceptedAnswers ? { acceptedAnswers: promptData.acceptedAnswers } : {}),
        ...(promptData.hints ? { hints: promptData.hints } : {}),
      };
      return {
        conceptNodeId: validNodeIds.has(rawNodeId) ? rawNodeId : fallbackNodeId,
        itemType,
        promptData: normalizedPrompt,
        rubric: Array.isArray(item.rubric) ? (item.rubric as PortableRubricCriterion[]) : null,
        allowVariants: item.allowVariants !== false,
      };
    })
    .filter((x): x is TemplatePracticeItem => x !== null);

  return {
    schemaVersion: "evalia.template.v1",
    templateId:
      typeof obj.templateId === "string" && obj.templateId.trim()
        ? obj.templateId.trim()
        : `tpl-${Date.now()}`,
    exportedAt: typeof obj.exportedAt === "string" ? obj.exportedAt : new Date().toISOString(),
    shareType: obj.shareType === "deck" ? "deck" : "subject",
    title,
    description: typeof obj.description === "string" ? obj.description : "",
    category: typeof obj.category === "string" && obj.category.trim() ? obj.category.trim() : "Community",
    tags: Array.isArray(obj.tags)
      ? obj.tags.filter((t): t is string => typeof t === "string").slice(0, 10)
      : [],
    language: obj.language === "en" ? "en" : "zh-CN",
    difficulty:
      obj.difficulty === "beginner" || obj.difficulty === "advanced" ? obj.difficulty : "intermediate",
    estimatedHours: typeof obj.estimatedHours === "number" ? obj.estimatedHours : 8,
    authorName:
      typeof obj.authorName === "string" && obj.authorName.trim()
        ? obj.authorName.trim()
        : "Evalia Community",
    goalPrompt: typeof obj.goalPrompt === "string" ? obj.goalPrompt : null,
    conceptNodes,
    practiceItems,
  };
}

/**
 * Curated built-in Community Templates so self-hosted Evalia instances work
 * immediately out-of-the-box with high-quality structured subjects & decks.
 */
export const BUILTIN_COMMUNITY_TEMPLATES: EvaliaTemplateBundle[] = [
  {
    schemaVersion: "evalia.template.v1",
    templateId: "builtin-transformer-llm",
    exportedAt: "2026-12-01T00:00:00.000Z",
    shareType: "subject",
    title: "Transformer & Modern LLM Architecture",
    description:
      "Deep dive into scaled dot-product attention, RoPE positional encoding, KV cache optimization, and RLHF/DPO alignment.",
    category: "AI & ML",
    tags: ["Transformer", "LLM", "Attention", "Deep Learning"],
    language: "en",
    difficulty: "advanced",
    estimatedHours: 14,
    authorName: "Evalia Curated",
    goalPrompt:
      "Master modern Transformer architectures from attention math to inference KV caching and post-training alignment.",
    conceptNodes: [
      {
        id: "t-root-1",
        parentId: null,
        orderIndex: 0,
        depth: 0,
        title: "1. Attention & Sequence Modeling",
        summary: "Core mechanics of self-attention, scaling, and multi-head projections.",
        learningObjectives: [
          "Derive scaled dot-product attention and why 1/sqrt(d_k) prevents vanishing softmax gradients",
          "Compare multi-head attention (MHA), grouped-query attention (GQA), and multi-query attention (MQA)",
        ],
        lessonMarkdown:
          "# Scaled Dot-Product Attention\n\nGiven queries $Q$, keys $K$, and values $V$:\n\n$$\\text{Attention}(Q, K, V) = \\text{softmax}\\left(\\frac{QK^\\top}{\\sqrt{d_k}}\\right)V$$\n\n## Why Divide by $\\sqrt{d_k}$?\nWhen entries of $q$ and $k$ are independent with mean $0$ and variance $1$, their dot product $q \\cdot k$ has variance $d_k$. Without scaling, large magnitudes push softmax into flat saturation regions where gradients vanish.\n\n## GQA vs MHA\nGrouped-Query Attention shares K/V heads across groups of query heads, drastically shrinking KV cache memory bandwidth during autoregressive decoding while preserving nearly all MHA quality.",
      },
      {
        id: "t-child-1",
        parentId: "t-root-1",
        orderIndex: 0,
        depth: 1,
        title: "1.1 Rotary Positional Embeddings (RoPE)",
        summary: "Encoding relative positions through 2D rotation matrices in Q/K space.",
        learningObjectives: [
          "Explain how rotating Q and K encodes relative distance (m - n) inside their dot product",
          "Understand context length extrapolation via NTK-aware scaling and YaRN",
        ],
        lessonMarkdown:
          "# Rotary Positional Embeddings (RoPE)\n\nRoPE applies a block-diagonal rotation matrix $R_{\\Theta, m}$ directly to query and key vectors at position $m$ so that:\n\n$$(R_m q)^\\top (R_n k) = q^\\top R_{n - m} k$$\n\nBecause the inner product depends strictly on relative offset $n - m$, RoPE combines cleanly with linear-space KV caching and generalizes better to long sequences than learned absolute embeddings.",
      },
      {
        id: "t-root-2",
        parentId: null,
        orderIndex: 1,
        depth: 0,
        title: "2. LLM Inference & Alignment",
        summary: "Prefill vs decode bottlenecks, KV cache memory math, and DPO vs PPO.",
        learningObjectives: [
          "Calculate KV cache VRAM footprint from layers, heads, head dimension, and sequence length",
          "Contrast PPO reward-model pipelines with Direct Preference Optimization (DPO)",
        ],
        lessonMarkdown:
          "# Prefill vs Decode & KV Cache\n\nAutoregressive generation splits into two regimes:\n- **Prefill**: Compute-bound matrix-matrix multiplications over all prompt tokens in parallel.\n- **Decode**: Memory-bandwidth-bound token-by-token generation reading model weights + KV cache every step.\n\n## Direct Preference Optimization (DPO)\nDPO reparameterizes the optimal KL-constrained RLHF policy in closed form, optimizing preferences directly with a binary cross-entropy loss against a frozen reference policy without training a separate reward model.",
      },
    ],
    practiceItems: [
      {
        conceptNodeId: "t-root-1",
        itemType: "single_choice",
        promptData: {
          question:
            "Why does Scaled Dot-Product Attention divide $QK^\\top$ by $\\sqrt{d_k}$ before applying softmax?",
          options: [
            { id: "A", text: "To reduce time complexity from $O(n^2)$ to $O(n \\log n)$" },
            {
              id: "B",
              text: "To keep dot-product variance near 1 and avoid softmax saturation with vanishing gradients",
            },
            { id: "C", text: "To force attention weights to be orthogonal across heads" },
            { id: "D", text: "To eliminate the need for positional encodings" },
          ],
          correctOptionIds: ["B"],
          explanation:
            "For zero-mean unit-variance entries, $\\text{Var}(q \\cdot k) = d_k$. Dividing by $\\sqrt{d_k}$ normalizes the variance back to 1 so softmax stays in a high-gradient regime.",
        },
        rubric: null,
        allowVariants: true,
      },
      {
        conceptNodeId: "t-child-1",
        itemType: "flashcard",
        promptData: {
          question: "What key algebraic property makes RoPE encode relative token distance?",
          answer:
            "Rotation matrices are orthogonal and satisfy $R_m^\\top R_n = R_{n-m}$, so the rotated Q-K dot product depends only on the relative offset $(n - m)$.",
          explanation:
            "This allows relative positional awareness inside standard dot-product attention without adding an $O(n^2)$ relative bias matrix.",
        },
        rubric: null,
        allowVariants: true,
      },
      {
        conceptNodeId: "t-root-2",
        itemType: "short_answer",
        promptData: {
          question:
            "Contrast the hardware bottleneck of LLM Prefill vs Decode phases, and explain how GQA mitigates the Decode bottleneck.",
          answer:
            "Prefill is compute-bound because all prompt tokens are processed in parallel matrix multiplications. Decode is memory-bandwidth-bound because each generated token must stream model weights and the entire KV cache from HBM. GQA shares K/V heads across groups of query heads, reducing KV cache size and memory bandwidth reads per decode step.",
          explanation:
            "Understanding compute-bound vs memory-bandwidth-bound regimes is essential for serving throughput optimization.",
        },
        rubric: [
          {
            id: "c1",
            criterion: "Identify Prefill vs Decode bottlenecks",
            weight: 3,
            expectedKeyPoints: ["Prefill is compute-bound", "Decode is memory-bandwidth-bound"],
          },
          {
            id: "c2",
            criterion: "Explain GQA's effect on KV cache",
            weight: 3,
            expectedKeyPoints: [
              "Shares K/V heads across query head groups",
              "Reduces KV cache VRAM and HBM read traffic",
            ],
          },
        ],
        allowVariants: true,
      },
    ],
  },
  {
    schemaVersion: "evalia.template.v1",
    templateId: "builtin-distributed-systems-zh",
    exportedAt: "2026-12-01T00:00:00.000Z",
    shareType: "subject",
    title: "分布式系统与高可用架构精要",
    description:
      "涵盖 CAP/PACELC、Raft 共识算法、分布式事务（2PC/Saga/Outbox）与缓存一致性实战，适合系统设计面试与后端进阶。",
    category: "计算机与架构",
    tags: ["分布式系统", "Raft", "系统设计", "高可用"],
    language: "zh-CN",
    difficulty: "intermediate",
    estimatedHours: 12,
    authorName: "Evalia 官方精选",
    goalPrompt: "系统掌握分布式共识、复制、容错与高并发缓存一致性核心原理与工程取舍。",
    conceptNodes: [
      {
        id: "ds-1",
        parentId: null,
        orderIndex: 0,
        depth: 0,
        title: "1. CAP 与 PACELC 定理",
        summary: "网络分区发生时一致性与可用性的权衡，以及无分区时的延迟权衡。",
        learningObjectives: [
          "准确区分线性一致性（Linearizability）与最终一致性",
          "用 PACELC 分析 Dynamo、Spanner 与 PostgreSQL 主从复制的取舍",
        ],
        lessonMarkdown:
          "# CAP 与 PACELC 定理\n\n在分布式系统中，网络分区（Partition, **P**）不可避免，因此真正的设计权衡发生在：\n- **发生分区时（P）**：选择 **C**（拒绝可能返回旧数据的请求）还是 **A**（继续响应但可能读到过期副本）。\n- **未发生分区时（E）**：PACELC 进一步指出仍需在 **L（低延迟）** 与 **C（强一致同步复制）** 之间权衡。\n\n> 常见误区：CAP 中的 C 特指**线性一致性（Linearizability）**，而非 ACID 中的约束一致性。",
      },
      {
        id: "ds-2",
        parentId: null,
        orderIndex: 1,
        depth: 0,
        title: "2. Raft 共识与日志复制",
        summary: "Leader 选举、任期（Term）、日志匹配特性与安全性证明。",
        learningObjectives: [
          "掌握 Leader / Follower / Candidate 三态流转与随机化选举超时机制",
          "解释为何新 Leader 不能直接提交前任 Term 的未提交日志",
        ],
        lessonMarkdown:
          "# Raft 共识算法核心\n\nRaft 将共识拆解为三个子问题：\n1. **Leader 选举**：利用单调递增的 `Term` 与随机选举超时避免活锁，候选人需拥有至少与多数派一样新的日志（比较最后日志的 `Term` 与 `Index`）。\n2. **日志复制**：Leader 接收写请求并追加日志，经多数派持久化后推进 `commitIndex`。\n3. **安全性**：Leader 只能通过提交**当前 Term** 的日志间接提交先前 Term 的日志（Figure 8 陷阱）。",
      },
      {
        id: "ds-3",
        parentId: null,
        orderIndex: 2,
        depth: 0,
        title: "3. 分布式事务与缓存一致性",
        summary: "Transactional Outbox、Saga 补偿模式与 Cache-Aside 双删取舍。",
        learningObjectives: [
          "设计基于本地消息表（Transactional Outbox）+ 幂等消费的最终一致链路",
          "分析先更新数据库再删缓存（Cache-Aside）在极端并发下的脏数据窗口",
        ],
        lessonMarkdown:
          "# 分布式事务与缓存一致性\n\n## Transactional Outbox 模式\n将业务表更新与待发布事件写入**同一个本地数据库事务**，再由后台轮询或 CDC（如 Debezium）将事件投递至消息队列，下游通过唯一事件 ID 实现幂等消费，彻底消除“DB 成功但 MQ 发送失败”的双写不一致。\n\n## Cache-Aside 策略\n推荐**先更新数据库，再删除缓存**（而非更新缓存）：删除操作幂等且避免并发写覆盖，同时在极端读写并发下可结合短 TTL 与订阅 binlog 异步删缓存兜底。",
      },
    ],
    practiceItems: [
      {
        conceptNodeId: "ds-1",
        itemType: "single_choice",
        promptData: {
          question: "根据 PACELC 定理，当分布式数据库**未发生网络分区（Else）**时，核心工程权衡发生在哪两者之间？",
          options: [
            { id: "A", text: "持久性（Durability）与隔离性（Isolation）" },
            { id: "B", text: "延迟（Latency）与一致性（Consistency）" },
            { id: "C", text: "吞吐量（Throughput）与压缩比（Compression）" },
            { id: "D", text: "分片数（Shards）与副本数（Replicas）" },
          ],
          correctOptionIds: ["B"],
          explanation: "PACELC 意为 If P then A/C, Else L/C：即便没有网络分区，同步多副本复制仍会在低延迟（L）与强一致性（C）之间做权衡。",
        },
        rubric: null,
        allowVariants: true,
      },
      {
        conceptNodeId: "ds-2",
        itemType: "fill_blank",
        promptData: {
          question: "在 Raft 算法中，为避免多个 Follower 同时发起选举导致选票瓜分（Split Vote），每个节点会使用随机化的 ____。",
          answer: "选举超时",
          acceptedAnswers: ["选举超时", "选举超时时间", "election timeout"],
          explanation: "随机化选举超时（如 150ms–300ms）确保大概率只有一个节点先超时成为 Candidate 并赢得多数选票。",
        },
        rubric: null,
        allowVariants: true,
      },
      {
        conceptNodeId: "ds-3",
        itemType: "short_answer",
        promptData: {
          question: "说明 Transactional Outbox（本地消息表）如何解决“更新数据库并发送 Kafka 消息”的双写一致性问题。",
          answer:
            "业务数据变更与事件记录写入同一个本地数据库事务中，依靠单机 ACID 保证原子提交；随后由异步 Relay 或 CDC 进程读取 Outbox 表投递到 Kafka；消费端通过事件 ID 去重保证幂等性，从而在至少一次投递语义下实现最终一致。",
          explanation: "核心在于把跨系统的双写转化为单库事务 + 异步可靠投递 + 消费幂等。",
        },
        rubric: [
          {
            id: "c1",
            criterion: "同库 ACID 原子写入",
            weight: 2,
            expectedKeyPoints: ["业务表与 Outbox 表在同一本地事务提交"],
          },
          {
            id: "c2",
            criterion: "异步可靠投递",
            weight: 2,
            expectedKeyPoints: ["后台轮询或 CDC 投递到消息队列", "至少一次投递"],
          },
          {
            id: "c3",
            criterion: "消费端幂等去重",
            weight: 2,
            expectedKeyPoints: ["消费者基于唯一 ID 幂等处理重复消息"],
          },
        ],
        allowVariants: true,
      },
    ],
  },
  {
    schemaVersion: "evalia.template.v1",
    templateId: "builtin-linear-algebra-en",
    exportedAt: "2026-12-01T00:00:00.000Z",
    shareType: "subject",
    title: "Linear Algebra & Matrix Decompositions",
    description:
      "Intuition-first review of vector spaces, eigenvalues, SVD, and positive semi-definite matrices with FSRS practice cards.",
    category: "Mathematics",
    tags: ["Linear Algebra", "SVD", "Eigenvalues", "Math"],
    language: "en",
    difficulty: "intermediate",
    estimatedHours: 10,
    authorName: "Evalia Curated",
    goalPrompt:
      "Build geometric intuition and exam fluency for rank, orthogonality, spectral decomposition, and SVD.",
    conceptNodes: [
      {
        id: "la-1",
        parentId: null,
        orderIndex: 0,
        depth: 0,
        title: "1. Rank, Nullspace & Fundamental Theorem",
        summary: "Four fundamental subspaces and the Rank-Nullity theorem.",
        learningObjectives: [
          "State and apply dim(Col(A)) + dim(Null(A)) = n",
          "Relate orthogonality between row space and nullspace",
        ],
        lessonMarkdown:
          "# The Rank-Nullity Theorem\n\nFor any $m \\times n$ matrix $A$:\n\n$$\\text{rank}(A) + \\dim(\\text{Null}(A)) = n$$\n\nEvery vector $x \\in \\mathbb{R}^n$ decomposes uniquely into a row-space component (mapped injectively to the column space) and a nullspace component (mapped to $0$).",
      },
      {
        id: "la-2",
        parentId: null,
        orderIndex: 1,
        depth: 0,
        title: "2. Eigenvalues & Singular Value Decomposition (SVD)",
        summary: "Spectral theorem for symmetric matrices and geometric SVD factorization.",
        learningObjectives: [
          "Factor any $m \\times n$ matrix as $A = U \\Sigma V^\\top$",
          "Use truncated SVD for best rank-$k$ matrix approximation (Eckart-Young theorem)",
        ],
        lessonMarkdown:
          "# Singular Value Decomposition (SVD)\n\nAny real matrix $A \\in \\mathbb{R}^{m \\times n}$ admits:\n\n$$A = U \\Sigma V^\\top$$\n\nwhere $U, V$ are orthogonal and $\\Sigma$ contains non-negative singular values $\\sigma_1 \\ge \\sigma_2 \\ge \\dots \\ge 0$. Geometrically, every linear map is a rotation ($V^\\top$), axis scaling ($\\Sigma$), and rotation ($U$).",
      },
    ],
    practiceItems: [
      {
        conceptNodeId: "la-1",
        itemType: "fill_blank",
        promptData: {
          question:
            "If a $5 \\times 8$ matrix $A$ has $\\text{rank}(A) = 3$, then the dimension of its nullspace $\\dim(\\text{Null}(A))$ equals ____.",
          answer: "5",
          acceptedAnswers: ["5"],
          explanation: "By Rank-Nullity, $\\text{rank}(A) + \\dim(\\text{Null}(A)) = n = 8$, so $8 - 3 = 5$.",
        },
        rubric: null,
        allowVariants: true,
      },
      {
        conceptNodeId: "la-2",
        itemType: "multiple_choice",
        promptData: {
          question: "Which statements are ALWAYS true for a real symmetric matrix $A = A^\\top$?",
          options: [
            { id: "A", text: "All eigenvalues of $A$ are real" },
            { id: "B", text: "Eigenvectors of distinct eigenvalues are orthogonal" },
            { id: "C", text: "All eigenvalues of $A$ are strictly positive" },
            { id: "D", text: "$A$ can be orthogonally diagonalized as $Q \\Lambda Q^\\top$" },
          ],
          correctOptionIds: ["A", "B", "D"],
          explanation:
            "By the Spectral Theorem, real symmetric matrices have real eigenvalues and an orthonormal eigenbasis ($A = Q\\Lambda Q^\\top$). Eigenvalues need not be positive unless $A$ is positive definite.",
        },
        rubric: null,
        allowVariants: true,
      },
    ],
  },
  {
    schemaVersion: "evalia.template.v1",
    templateId: "builtin-aws-saa-deck-zh",
    exportedAt: "2026-12-01T00:00:00.000Z",
    shareType: "deck",
    title: "云原生与 Kubernetes 高频考点题包",
    description:
      "聚焦 Pod 调度、Service 网络转发、StatefulSet 存储与 HPA/VPA 弹性伸缩的精选间隔复习题包，开箱即练。",
    category: "云原生与运维",
    tags: ["Kubernetes", "Docker", "Cloud Native", "刷题包"],
    language: "zh-CN",
    difficulty: "intermediate",
    estimatedHours: 6,
    authorName: "Evalia 官方精选",
    goalPrompt: "通过高频题包巩固 Kubernetes 核心控制器、网络与调度考点。",
    conceptNodes: [
      {
        id: "k8s-1",
        parentId: null,
        orderIndex: 0,
        depth: 0,
        title: "Pod 生命周期与探针",
        summary: "Startup / Readiness / Liveness 三类探针的职责与故障行为差异。",
        learningObjectives: ["区分 Readiness 摘除流量与 Liveness 重启容器的适用场景"],
        lessonMarkdown: null,
      },
      {
        id: "k8s-2",
        parentId: null,
        orderIndex: 1,
        depth: 0,
        title: "Service、Ingress 与网络策略",
        summary: "ClusterIP、Headless Service 与 kube-proxy IPVS 转发机制。",
        learningObjectives: ["理解 Headless Service 为 StatefulSet 提供稳定 DNS 记录的原理"],
        lessonMarkdown: null,
      },
    ],
    practiceItems: [
      {
        conceptNodeId: "k8s-1",
        itemType: "single_choice",
        promptData: {
          question: "当 Kubernetes Pod 的 **ReadinessProbe** 连续失败时，kubelet / 控制面会执行什么动作？",
          options: [
            { id: "A", text: "立即杀死并重启该容器" },
            { id: "B", text: "将该 Pod IP 从关联 Service 的 Endpoints / EndpointSlice 中摘除，不再转发流量" },
            { id: "C", text: "将整个 Node 标记为 NotReady 并驱逐所有 Pod" },
            { id: "D", text: "永久删除该 Pod 并不再重建" },
          ],
          correctOptionIds: ["B"],
          explanation: "ReadinessProbe 控制是否接收流量（摘除 Endpoints），而 LivenessProbe 失败才会触发容器重启。",
        },
        rubric: null,
        allowVariants: true,
      },
      {
        conceptNodeId: "k8s-2",
        itemType: "flashcard",
        promptData: {
          question: "Headless Service（`clusterIP: None`）在 StatefulSet 中的核心作用是什么？",
          answer:
            "不分配虚拟 ClusterIP，直接通过 CoreDNS 为每个 Pod 返回独立的 A/AAAA 记录（如 `pod-0.svc.ns.svc.cluster.local`），使有状态集群节点能够按稳定域名互相发现与寻址。",
          explanation: "常见于 Raft/Etcd、Kafka、Redis Cluster 与 PostgreSQL 主从拓扑。",
        },
        rubric: null,
        allowVariants: true,
      },
    ],
  },
];
