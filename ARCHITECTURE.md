# Evalia Architecture & Design Document

> **Evalia** — Open-source AI-native platform for learning, spaced practice, and exams.  
> 开源的 AI 原生「学、练、考」一体化平台。

- **Status**: v0.4 Implemented (Phase 1 + v0.1 Closed Loop + v0.2 Self-Hosting & Interop + v0.3 CAT Diagnostics, Sharing & Templates, Mobile PWA Offline Sync, and Enterprise/Campus OIDC SSO + v0.4 Security Hardening & Native Desktop/Mobile Clients Complete)
- **License**: Apache-2.0
- **Repository**: `git@github.com:hacksynth/evalia.git`

---

## 1. 产品愿景与设计原则

### 1.1 核心定位

传统学习工具往往高度割裂：阅读资料在一个工具、记笔记在一个工具、Anki 间隔复习在一个工具、刷题与模拟考试又在另一个工具；而市面上大多数所谓“AI 学习工具”只是在传统界面旁挂了一个通用聊天框，无法把**知识理解、遗忘曲线、测验诊断**真正连成数据闭环。

**Evalia** 致力于打造一个**个人学习者优先、可一键自托管的开源 AI 原生「学、练、考」一体化平台**。用户既可以导入自己的教材、PDF、Markdown 笔记或网页，也可以直接输入学习/备考目标，由系统将其组织为一棵**带原文溯源的知识概念树（Knowledge Concept Tree）**，并围绕同一套知识状态无缝驱动：

1. **学（Learn）**：结构化精讲 + 原文溯源 + 上下文 AI 导师（划词追问、费曼复述、薄弱点一键转练习）。
2. **练（Spaced Practice）**：基于 `FSRS` 的多题型间隔复习 + AI 同知识点动态变式防机械背诵 + 主观简答 AI 批改。
3. **考（Exams）**：按知识点/薄弱项蓝图组卷 + 限时真实模考 + 基于评分细则（Rubric）的结构化 AI 阅卷 + 考后诊断自动回流 FSRS。

### 1.2 核心设计原则

- **统一知识锚点（Single Knowledge Anchor）**：所有文档片段、精讲笔记、AI 辅导对话、FSRS 练习槽、模考题目都显式绑定到知识概念树中的 `concept_node`，确保“学过什么、忘了什么、考错什么”在同一坐标系下流转。
- **有据可查（Grounded & Citable）**：资料驱动场景下，AI 生成的精讲、练习解析与导师回答保留源文件与页码/段落锚点引用，降低幻觉并便于随时回看原文。
- **反死记硬背（Anti-Rote Practice）**：支持在 FSRS 间隔复习时切换“原题复习”或“AI 同知识点变式重出”，检验真实迁移理解而非题干肌肉记忆。
- **极简自托管（Self-Host First）**：默认仅需 `Docker Compose` 2 个容器（`evalia` + `pgvector`），不强依赖 Redis、独立向量库或重型微服务，兼顾个人低成本部署与小团队扩展。
- **模型无关（BYOK & Model-Agnostic）**：支持主流商业模型与本地 Ollama / OpenAI 兼容网关，并按任务复杂度分角色路由模型，平衡推理质量与 Token 成本。

### 1.3 目标用户与使用模式

- **核心用户**：自学者、备考者（考研/认证/技术栈深度学习）、研究者与工程师。
- **部署模式**：
  - **个人自托管（默认优先）**：单机 Docker Compose 启动，支持邮箱账号或本地单人快捷模式。
  - **小团队/学习小组共享**：通过基础多用户体系、首用户管理员与 `ALLOW_SIGNUP` 开关支持按账号隔离学习空间。

---

## 2. 核心领域模型与「学-练-考」闭环

### 2.1 端到端闭环流程

```mermaid
flowchart LR
    subgraph Ingest["1. 知识输入与建模"]
        S1["资料导入<br/>PDF / MD / TXT / URL"] --> P["Parser 与切片向量化"]
        S2["学习目标输入<br/>Topic / Exam Goal"] --> T
        P --> T["知识概念树<br/>Knowledge Concept Tree"]
    end

    subgraph Learn["2. 学 (Learn)"]
        T --> L1["结构化精讲 + 原文溯源"]
        L1 <--> L2["上下文 AI 导师<br/>划词追问 / 费曼检验"]
    end

    subgraph Practice["3. 练 (Spaced Practice)"]
        L1 --> PR1["FSRS 间隔复习队列"]
        L2 -- "薄弱点一键转题" --> PR1
        PR1 --> PR2["多题型作答<br/>原题 / AI 动态变式"]
        PR2 --> PR3["本地即判 / AI 要点批改"]
    end

    subgraph Exam["4. 考 (Exams)"]
        T --> E1["AI 蓝图组卷"]
        E1 --> E2["限时真实模考"]
        E2 --> E3["客观即判 + Rubric AI 阅卷"]
        E3 --> E4["知识树诊断报告"]
    end

    PR3 -- "更新 FSRS 状态与 Retrievability" --> M["双层掌握度引擎"]
    E4 -- "更新考试得分率" --> M
    E4 -- "错题自动入队 / 重置复习" --> PR1
    M -- "热力图与薄弱项预警" --> T
```

### 2.2 统一知识容器：Subject 与 Knowledge Concept Tree

- **Subject（科目/学习项目）**：顶层隔离容器，包含标题、描述、目标语言（`en` / `zh-CN`）、关联源资料、知识概念树、练习池与考试记录。
- **Sources（源资料）**：支持上传 `Markdown`、`TXT`、`文本型 PDF`（保留页码元数据）或抓取 `Web URL`，解析为带位置锚点的 `source_chunks` 并写入向量索引。
- **Knowledge Concept Tree（知识概念树）**：
  - 层次化的概念节点树（如 `章 -> 节 -> 核心概念`），支持由导入资料自动抽取，或由学习目标直接生成，也支持用户手动增删改、拖拽排序与合并拆分。
  - 每个节点维护：`title`、`summary`、`learning_objectives`、`lesson_markdown`、`source_citations` 以及由掌握度引擎实时计算的 `mastery_score` 与 `mastery_status`。

### 2.3 支柱一：学（Learn）

- **结构化精讲页**：每个知识节点按需或批量由 AI 生成结构化精讲（核心直觉、形式化定义/公式、示例/代码、常见误区、原文引用锚点），内容以 Markdown 存储并支持学习者直接编辑批注。
- **原文溯源查看**：点击引用角标可展开对应的原始文本片段与来源页码/URL，核对上下文。
- **上下文 AI 导师**：
  - 内置当前知识节点讲义、所属科目 RAG 检索上下文及该节点近期错题摘要。
  - 支持**划词追问**（选中段落/公式直接解释或举反例）。
  - 支持**费曼复述模式**（学习者用自己的话解释概念，AI 指出逻辑漏洞、隐含假设与概念混淆）。
  - 支持**一键转练习**：将对话中暴露的薄弱点或混淆点直接生成为绑定该节点的 FSRS 练习卡。

### 2.4 支柱二：练（Spaced Practice）

- **调度算法**：基于官方 TypeScript 实现 `ts-fsrs`，维护每张练习卡/概念复习槽的记忆稳定性（`stability`）、难度（`difficulty`）、到期时间（`due`）与遗忘次数（`lapses`）。
- **v0.1 支持题型**：
  1. `flashcard`：正面提问 / 背面答案与解析（支持自评 1-4 档）。
  2. `single_choice` / `multiple_choice`：单选与多选，本地毫秒级判分 + 选项级解析。
  3. `fill_blank`：填空/挖空题，支持标准匹配与 AI 语义等价校验（可选）。
  4. `short_answer`：简答 / 费曼复述题，由 AI 对照题目评分要点（`rubric`）逐条批改，指出命中点与缺失点，并给出推荐的 FSRS 评分档位（`Again / Hard / Good / Easy`，允许用户最终确认）。
- **AI 动态变式复习（Anti-Rote Variant Mode）**：
  - 复习到期卡片时，支持一键或默认开启「变式模式」：AI 基于同一 `concept_node`、原题考察目标与过往变式摘要，实时生成换情境、换数值或换切入角度的新题。
  - 变式题的作答结果更新**同一个复习槽的 FSRS 状态**，并将本次生成的题面与作答记录存入 `practice_reviews` 审计历史，避免题库无限膨胀。

### 2.5 支柱三：考（Exams）

- **AI 蓝图组卷（Exam Blueprint）**：
  - 支持按「全科综合」「薄弱知识点定向突破」「自定义节点范围」构建试卷蓝图。
  - 可配置总题量、总时长、各题型配比（选择/填空/简答/综合论述）与难度分布。
  - 优先复用未近期考过的优质题库题并结合 AI 定向出题，确保每道考题严格绑定 `concept_node_id` 与结构化 `rubric`。
- **真实模考模式（Exam Room）**：
  - 倒计时、答题卡导航、标记待查、自动草稿保存、屏蔽 AI 导师与即时提示。
  - 支持手动交卷或超时自动交卷。
- **Rubric 结构化 AI 阅卷**：
  - 客观题同步即时判分；主观/简答/论述题通过后台任务队列由 `reasoning` 角色模型按 `rubric` 逐条给分（输出每条得分、扣分原因与改进示范，严格经 Zod Schema 校验）。
- **诊断报告与自动闭环**：
  - 考后生成分知识节点得分热力图、失分归因与优先复习清单。
  - **自动回流 FSRS**：对得分低于阈值（默认 `< 70%`）的考题，系统自动将其对应复习槽标记为高优待复习（或为新错题创建 FSRS 练习卡并安排立即/次日复习），同时刷新知识树掌握度。

---

## 3. 核心算法：双层掌握度与 FSRS 联动模型

Evalia 采用**「卡片/复习槽级 FSRS + 知识节点级遗忘感知掌握度」**双层混合模型，解决传统系统“要么只看静态正确率不感知遗忘、要么纯按概念调度丢掉具体错题曲线”的痛点。

### 3.1 第一层：卡片/复习槽级 FSRS（`practice_items`）

每个 `practice_item` 充当一个独立的 FSRS 记忆槽（Review Slot），维护标准 `ts-fsrs` 状态字段：

- `fsrs_state`: `0 (New) | 1 (Learning) | 2 (Review) | 3 (Relearning)`
- `stability` ($S$): 记忆稳定性（天），表示可提取概率从 100% 降至 90% 所需天数
- `difficulty` ($D$): 题目主观难度 $[1, 10]$
- `due_at`: 下次到期复习时间
- `last_review_at`: 上次复习时间
- `reps` / `lapses`: 复习次数与遗忘次数

在任意时刻 $t$，对已复习过的卡片 $i$，其**实时可提取概率（Retrievability）** $R_i(t) \in [0, 1]$ 通过 `ts-fsrs` 标准遗忘曲线计算：

$$
R_i(t) = \left(1 + \text{FACTOR} \cdot \frac{\Delta t_i}{S_i}\right)^{\text{DECAY}}
$$

其中 $\Delta t_i = \max(0, t - t_{\text{last}, i})$（单位：天），新卡（`reps = 0`）默认 $R_i(t) = 0$。

### 3.2 第二层：知识节点级遗忘感知掌握度（`concept_nodes`）

对于一个叶子知识节点 $c$，其掌握度 $M(c, t) \in [0, 100]$ 由三部分共同决定：

1. **练习记忆信号 $P(c, t)$（Retrievability 均值与覆盖度修正）**：
   - 设节点 $c$ 下共有 $n$ 张已激活练习卡，活跃复习均值 $\bar{R}(c, t) = \frac{1}{n}\sum_{i=1}^{n} R_i(t)$。
   - 引入覆盖度平滑因子 $\gamma(n) = 1 - e^{-n / k}$（默认 $k = 3$），防止节点只有 1 张极简单卡片时掌握度虚高到 100%。
   - $P(c, t) = \bar{R}(c, t) \cdot \gamma(n)$。

2. **考试验证信号 $E(c, t)$（时间衰减加权考试得分率）**：
   - 设节点 $c$ 在历史模考中有得分记录 $\{(s_j, t_j)\}$，其中 $s_j \in [0, 1]$ 为单题得分率，$t_j$ 为交卷时间。
   - 按半衰期 $H = 30$ 天赋予时间权重 $w_j = 0.5^{(t - t_j) / H}$，得：
     $$
     E(c, t) = \frac{\sum_j w_j s_j}{\sum_j w_j}
     $$
   - 同时计算考试有效权重 $\beta \in [0, 0.45]$（无考试记录时 $\beta = 0$；随有效考试题数增加平滑收敛至 $0.45$）。

3. **综合掌握度公式**：
   $$
   M(c, t) = 100 \times \Big((1 - \beta) \cdot P(c, t) + \beta \cdot E(c, t)\Big)
   $$

4. **父节点聚合（Tree Rollup）**：
   - 非叶子节点的掌握度为其所有子节点掌握度的加权均值（默认按各子节点下练习覆盖权重或均权聚合），在概念树上实时呈现整章/整科的健康度。

5. **节点状态划分（`mastery_status`）**：
   - `unstarted`：未阅读精讲且无任何练习/考试记录。
   - `learning`：已开始学习或 $M < 40$。
   - `practicing`：$40 \le M < 75$。
   - `mastered`：$M \ge 75$ 且近期无高危遗忘到期卡。
   - `at_risk`：曾达到 `practicing`/`mastered`，但因遗忘曲线衰减导致 $M$ 跌破 $55$，或在最近一次模考中该节点得分率 $< 60\%$。

### 3.3 考后回流 FSRS 的确定性规则

当一场考试完成阅卷并触发 `syncExamFeedbackToFsrs(examId)` 时，对每道得分率 $s < 0.7$ 的题目：

1. **若考题源自已有 `practice_item`**：
   - 写入一条 `source = 'exam'` 的 `practice_reviews` 记录。
   - 对该卡片应用 `ts-fsrs` 的 `Rating.Again`（若 $s < 0.4$）或 `Rating.Hard`（若 $0.4 \le s < 0.7$），将 `due_at` 提前至立即可练或次日。
2. **若考题为模考新生成题目**：
   - 自动将其转换为绑定同一 `concept_node_id` 的新 `practice_item`（保留 `rubric` 与解析），并置为高优 `due_at = now()` 进入间隔复习队列。
3. **重算掌握度**：
   - 触发对应 `concept_node` 及其祖先路径的 `recomputeConceptMastery()`。

---

## 4. 系统架构与 Monorepo 结构

### 4.1 技术栈选型

| 层级 | 技术选型 | 选型理由 |
| :--- | :--- | :--- |
| **包管理与 Monorepo** | `pnpm` Workspaces + `Turborepo`（可选） | 依赖共享清晰、构建缓存快、全栈统一 TypeScript |
| **前端与全栈框架** | Next.js (App Router) + React 19 + TypeScript | SSR/Streaming AI 体验优秀、单一应用打包部署简单 |
| **UI 与样式** | Tailwind CSS + shadcn/ui + Lucide Icons | 可完全定制温润学术风设计系统，无黑盒依赖 |
| **内容渲染** | `react-markdown` + `remark-gfm` + `remark-math` + `rehype-katex` + `Shiki` + `Mermaid` | 覆盖理工科公式、代码块与结构图 |
| **国际化** | `next-intl` | 原生支持 Next.js App Router 中英双语切换 |
| **数据库与向量** | PostgreSQL 17 + `pgvector` + Drizzle ORM | 单数据库同时解决关系存储、向量检索、全文搜索与任务队列 |
| **AI 编排层** | Vercel AI SDK (`ai`) + Zod | 统一流式对话、结构化输出（Structured Outputs）与多厂商适配 |
| **间隔重复引擎** | `ts-fsrs` | 现代 FSRS 算法官方 TypeScript 库，零额外服务依赖 |
| **认证** | Better Auth | Drizzle 原生适配、无供应商锁定、支持密码与 OAuth 扩展 |

### 4.2 系统组件拓扑

```mermaid
flowchart TB
    Browser["Web Browser<br/>Next.js React UI (EN / ZH)"]

    subgraph Container1["Container 1: evalia-app (Node.js / Next.js)"]
        WebApp["Next.js App Router<br/>Pages / Server Actions / API Routes"]
        Auth["Better Auth Layer"]
        Core["packages/core<br/>FSRS / Mastery / Exam Engine"]
        AILayer["packages/ai<br/>Provider Router / RAG / Prompts"]
        Parsers["packages/parsers<br/>MD / TXT / URL / PDF + Plugin API"]
        Worker["In-Process Background Worker<br/>Postgres SKIP LOCKED Poller"]
        Storage["Storage Adapter<br/>Local FS (/data) / S3 Interface"]
    end

    subgraph Container2["Container 2: pgvector/pgvector:pg17"]
        PG[("PostgreSQL 17<br/>Relational + pgvector + FTS + Job Queue")]
    end

    LLM["External / Local LLMs<br/>OpenAI / Anthropic / Gemini / Ollama"]

    Browser <--> WebApp
    WebApp --> Auth
    WebApp --> Core
    WebApp --> AILayer
    WebApp --> Storage
    WebApp <--> PG
    Worker <--> PG
    Worker --> Parsers
    Worker --> AILayer
    Worker --> Core
    AILayer <--> LLM
```

> **异步 Worker 设计说明**：v0.1 采用与 `evalia-app` 同镜像的轻量 Worker 机制（通过 Postgres `background_jobs` 表配合 `FOR UPDATE SKIP LOCKED` 消费任务，支持单容器内同进程启动或按环境变量拆分为独立 `evalia-worker` 容器），避免引入 Redis/BullMQ，同时保证长耗时任务（大 PDF 解析、知识树生成、整卷 Rubric 阅卷）具备崩溃重试与进度追踪能力。
>
> **当前实现**：Worker 由 `instrumentation.ts` 在 Node 进程内启动（`EVALIA_WORKER_MODE=inline`，默认；多副本时其余副本可设为 `off`），代码位于 `apps/web/src/server/jobs/`。已接入的任务类型：`parse_source`（资料解析 + 切片 + 向量化）、`generate_concept_tree`（知识树生成）、`grade_exam`（整卷阅卷），客户端以 `Prefer: respond-async` 触发，经 `GET /api/jobs/:jobId` 轮询；不带该头时仍同步执行。SDK 的 `importSource` / `runConceptTreeGeneration` 封装了“入队 + 轮询”，桌面端快传与移动端快传、移动端知识树生成均已走异步（旧服务端不识别该头时自动回落为同步结果）。运行中的任务每 30 秒续租锁，超过 `EVALIA_JOB_STALE_SECONDS` 未续租即重新入队或判定失败；失败按 30s 起指数退避重试，最多 `max_attempts` 次。课程生成与组卷仍为同步请求。

### 4.3 Monorepo 目录规划

```text
evalia/
├── ARCHITECTURE.md               # 系统架构、领域模型与数据库设计总览
├── DESIGN.md                     # 前端视觉与 UI 设计系统规范
├── LICENSE                       # Apache-2.0
├── README.md                     # 英文 README
├── README.zh-CN.md               # 中文 README
├── docker-compose.yml            # 2 容器自托管编排 (app + pgvector)
├── Dockerfile                    # 多阶段精简生产镜像
├── .env.example                  # 环境变量模板
├── package.json                  # pnpm workspace root
├── pnpm-workspace.yaml
├── apps/
│   ├── web/                      # Next.js App Router 应用
│   │   ├── src/
│   │   │   ├── app/              # 路由、布局、API Route Handlers
│   │   │   ├── components/       # 业务组件与 shadcn/ui 基础组件
│   │   │   ├── messages/         # i18n 文案 (en.json / zh-CN.json)
│   │   │   ├── server/           # Server Actions、权限校验、Worker 调度
│   │   │   └── lib/              # 前端工具与状态管理
│   │   └── next.config.ts
│   ├── desktop/                  # Tauri v2 桌面端：本地多实例壳 + 远程 WebView + Rust 原生能力（src-tauri/）
│   └── mobile/                   # Expo / React Native 移动端：学习闭环 + expo-sqlite 离线 + 扫码配对（eas.json）
└── packages/
    ├── db/                       # Drizzle Schema、迁移脚本、DB 客户端与队列原语
    ├── core/                     # 纯领域逻辑：FSRS 封装、双层掌握度算法、组卷与客观判分
    ├── ai/                       # BYOK 厂商注册、角色路由、RAG 检索、Zod 输出协议、Prompt 模板
    ├── parsers/                  # DocumentParser 接口、内置 MD/TXT/URL/PDF 解析器、切片器
    └── sdk/                      # @evalia/sdk：客户端类型化 API、PKCE 认证中转、扫码配对与离线同步重试
```

> 多端客户端（桌面端 / 移动端）的完整设计见 [docs/clients-architecture-plan.md](./docs/clients-architecture-plan.md)，构建发布流程见下文 [7.4 多端客户端构建与发布](#74-多端客户端构建与发布)。

---

## 5. 数据库 Schema 设计（PostgreSQL + `pgvector`）

所有业务表均采用 `uuid`（或 `cuid2`/`nanoid`）主键、显式 `user_id` 租户隔离以及 `created_at` / `updated_at` 时间戳。

### 5.1 核心实体关系

```mermaid
erDiagram
    users ||--o{ ai_provider_configs : configures
    users ||--o{ subjects : owns
    subjects ||--o{ sources : contains
    sources ||--o{ source_chunks : splits_into
    subjects ||--o{ concept_nodes : organizes
    concept_nodes ||--o{ concept_nodes : parent_of
    concept_nodes ||--o{ tutor_threads : discusses
    tutor_threads ||--o{ tutor_messages : has
    concept_nodes ||--o{ practice_items : schedules
    practice_items ||--o{ practice_reviews : logs
    subjects ||--o{ exams : evaluates
    exams ||--o{ exam_questions : contains
    concept_nodes ||--o{ exam_questions : tests
```

### 5.2 主要数据表定义

#### 1. 用户、认证与 AI 配置
- `users` / `sessions` / `accounts` / `verifications`：由 Better Auth 管理，`users` 扩展 `role`（`admin | user`）与 `locale`（`en | zh-CN`）。
- `system_settings`：全局配置项（如 `allow_signup`、默认存储方式、默认模型预设）。
- `ai_provider_configs`：
  - `id`, `user_id`（可空表示系统级默认配置）
  - `provider_type`：`openai | anthropic | google | openai_compatible | ollama`
  - `name`, `base_url`
  - `api_key_encrypted`（AES-256-GCM 密文 + IV + AuthTag）
  - `is_enabled`
- `ai_role_routes`：
  - `id`, `user_id`
  - `role`：`reasoning | fast | embedding`
  - `provider_config_id`, `model_id`
  - `embedding_dimensions`（仅 `embedding` 角色使用，如 `1536` / `768` / `1024`）

#### 2. 科目、资料与 RAG 切片
- `subjects`：
  - `id`, `user_id`, `title`, `description`, `goal_prompt`, `language`（`en | zh-CN`）
  - `embedding_model_fingerprint`（记录当前科目向量模型签名，切换 Embedding 模型时提示重建索引）
  - `archived_at`
- `sources`：
  - `id`, `subject_id`, `user_id`
  - `source_type`：`pdf | markdown | txt | url`
  - `title`, `original_filename`, `source_url`, `storage_key`, `mime_type`, `byte_size`, `content_hash`
  - `parser_id`（如 `builtin-pdf`, `builtin-markdown`, `builtin-url`）
  - `parse_status`：`pending | processing | ready | failed`, `parse_error`, `page_count`
- `source_chunks`：
  - `id`, `source_id`, `subject_id`, `chunk_index`
  - `content`（纯文本/Markdown 切片）
  - `token_count`
  - `metadata` JSONB（`page_number`, `heading_path`, `char_start`, `char_end`）
  - `content_tsv`（`tsvector` 生成列，支持 GIN 全文索引）
  - `embedding`（`vector` 列，支持不同维度或统一规范化至 `halfvec`/`vector(1536)` 策略；详见 §6.3）

#### 3. 知识概念树与学习辅导
- `concept_nodes`：
  - `id`, `subject_id`, `parent_id`（自关联树）
  - `order_index`, `depth`, `title`, `summary`, `learning_objectives` JSONB
  - `lesson_markdown`（结构化精讲内容）, `lesson_status`（`empty | generating | ready`）
  - `source_citations` JSONB（`[{ chunkId, sourceId, sourceTitle, pageNumber, excerpt }]`）
  - `mastery_score`（`real`, `0..100`）, `mastery_status`（`unstarted | learning | practicing | mastered | at_risk`）, `mastery_updated_at`
- `tutor_threads`：
  - `id`, `subject_id`, `concept_node_id`（可空，科目级总导师或节点级导师）, `user_id`, `mode`（`socratic | feynman | qa`）, `title`
- `tutor_messages`：
  - `id`, `thread_id`, `role`（`user | assistant | system`）, `content`, `selected_excerpt`, `citations` JSONB, `created_at`

#### 4. 间隔练习（FSRS）
- `practice_items`：
  - `id`, `subject_id`, `concept_node_id`, `user_id`
  - `item_type`：`flashcard | single_choice | multiple_choice | fill_blank | short_answer`
  - `prompt_data` JSONB（题干、选项、标准答案、解析、参考要点）
  - `rubric` JSONB（简答题分点评分标准：`[{ criterion, weight, expected_key_points }]`）
  - `source_citations` JSONB
  - `allow_variants`（`boolean`, default `true`）
  - `origin`：`ai_generated | tutor_converted | exam_mistake | manual`
  - **FSRS 状态列**：`fsrs_state`, `due_at`, `stability`, `difficulty`, `elapsed_days`, `scheduled_days`, `reps`, `lapses`, `last_review_at`
  - `is_suspended`（`boolean`）
  - 索引：`(user_id, due_at) WHERE is_suspended = false`、`(concept_node_id)`
- `practice_reviews`：
  - `id`, `practice_item_id`, `user_id`, `reviewed_at`
  - `review_mode`：`exact | variant | exam_sync`
  - `rendered_prompt` JSONB（实际呈现给用户的题面，保留变式历史）
  - `user_answer` JSONB
  - `is_correct`（`boolean | null`）, `ai_score`（`real | null`）, `ai_feedback` JSONB
  - `rating`：`1 (Again) | 2 (Hard) | 3 (Good) | 4 (Easy)`
  - `duration_ms`
  - `fsrs_before` JSONB, `fsrs_after` JSONB

#### 5. 考试与诊断闭环
- `exams`：
  - `id`, `subject_id`, `user_id`, `title`
  - `blueprint` JSONB（`scope`, `conceptNodeIds`, `questionDistribution`, `difficultyDistribution`, `durationMinutes`）
  - `status`：`generating | ready | in_progress | grading | graded | failed`
  - `started_at`, `submitted_at`, `expires_at`
  - `total_points`, `earned_points`, `percentage_score`
  - `diagnostic_report` JSONB（各知识节点得分、薄弱项归因、建议复习路径）
  - `feedback_synced_at`
- `exam_questions`：
  - `id`, `exam_id`, `concept_node_id`, `source_practice_item_id`（可选）
  - `order_index`, `question_type`, `points`
  - `prompt_data` JSONB, `rubric` JSONB
  - `user_answer` JSONB, `flagged`（`boolean`）
  - `earned_points`, `grading_status`（`pending | graded | failed`）, `grading_detail` JSONB（逐条 Rubric 得分与评语）
  - `synced_practice_item_id`（回流关联的 FSRS 练习卡 ID）

#### 6. 异步任务队列
- `background_jobs`：
  - `id`, `user_id`, `job_type`, `payload` JSONB
  - `status`：`queued | running | completed | failed | cancelled`
  - `progress`（`0..100`）, `progress_message`
  - `attempts`, `max_attempts`, `run_after`, `locked_at`, `locked_by`, `result` JSONB, `error_message`
  - 索引：`(status, run_after)`

---

## 6. AI 架构、模型路由与文档解析管道

### 6.1 BYOK 多厂商接入与分角色路由

通过 `packages/ai` 统一封装 Vercel AI SDK：

| 厂商类型 | SDK 适配 | 典型模型示例 |
| :--- | :--- | :--- |
| `openai` | `@ai-sdk/openai` | GPT-4o / o3-mini / text-embedding-3-small |
| `anthropic` | `@ai-sdk/anthropic` | Claude 3.7 Sonnet / Haiku |
| `google` | `@ai-sdk/google` | Gemini 2.5 Pro / Flash / text-embedding-004 |
| `openai_compatible` | `@ai-sdk/openai-compatible` | DeepSeek / OpenRouter / SiliconFlow / vLLM |
| `ollama` | `@ai-sdk/openai-compatible`（默认 `/v1`） | Qwen / Llama / nomic-embed-text |

**分角色模型路由（Role-Based Routing）**：
- **`reasoning`（深度推理角色）**：知识树架构拆解、模考蓝图出题、主观题 Rubric 结构化阅卷、考后深度诊断。
- **`fast`（快速响应角色）**：划词解释、日常 AI 导师流式对话、FSRS 变式重出、简答题快速批改与摘要。
- **`embedding`（向量角色）**：文档切片向量化与查询向量化。

**配置优先级**：用户 UI 配置（加密存库） > 系统管理员默认配置 > 环境变量预设（`EVALIA_DEFAULT_*`），便于个人自托管开箱即用。

### 6.2 结构化输出与可靠性保障

凡涉及系统状态写入的 AI 调用（知识树生成、题库出题、变式生成、简答批改、Rubric 阅卷、考后诊断），均强制使用 **Vercel AI SDK `generateObject` + 严格 Zod Schema**：
- 自动校验题型字段完整性（如单选题必须恰好 1 个正确选项、Rubric 各维度权重之和等于题目总分）。
- 失败时自动带错误上下文重试（最多 2 次），并记录完整失败原因到 `background_jobs`。
- 所有 Prompt 模板内置语言约束指令，默认遵循 `subject.language`（`en` 或 `zh-CN`）。

### 6.3 混合检索（Hybrid RAG）与 Embedding 维度兼容

- **混合检索**：召回 `source_chunks` 时同时执行：
  1. `pgvector` 余弦相似度检索（Top-K）
  2. PostgreSQL `tsvector` 全文检索（关键词精确匹配，尤其对术语、公式符号、专有名词非常有效）
  3. 使用 **RRF（Reciprocal Rank Fusion）** 融合重排，将 Top-N 片段连同 `sourceTitle` 与 `pageNumber` 注入上下文。
- **Embedding 维度策略**：
  - `source_chunks.embedding` 使用无固定维度的 `vector` 列配合按模型维度创建的表达式索引，或默认采用可配置维度（`EMBEDDING_DIMENSIONS`，默认 `1536`）并在切换模型时检查 `subjects.embedding_model_fingerprint`，提示一键重建该科目向量索引，避免不同维度向量混查报错。

### 6.4 可插拔文档解析架构（`packages/parsers`）

定义统一的 `DocumentParser` 接口：

```ts
export interface ParsedSection {
  content: string;
  pageNumber?: number;
  headingPath?: string[];
  charStart?: number;
  charEnd?: number;
}

export interface DocumentParser {
  id: string;
  supportedMimeTypes: string[];
  parse(input: {
    buffer?: Buffer;
    url?: string;
    filename?: string;
    options?: Record<string, unknown>;
  }): Promise<{
    title?: string;
    pageCount?: number;
    sections: ParsedSection[];
  }>;
}
```

- **v0.1 内置解析器**：
  - `MarkdownParser`：按标题层级保留 `headingPath` 进行语义切片，不截断代码块与公式块。
  - `PlainTextParser`：按段落边界与重叠窗口切片。
  - `WebUrlParser`：带 SSRF 校验的 HTTP 抓取 + Readability 正文抽取 + Turndown 转 Markdown。
  - `TextPdfParser`：基于 `unpdf` / `pdfjs-dist` 按页抽取文本并精确记录 `pageNumber`，便于原文页码溯源。
- **v0.2 扩展插件（复用同一接口）**：
  - `MultimodalVisionPdfParser`：将扫描 PDF / 公式页渲染为图片，交由视觉 LLM 转写为含 LaTeX 的 Markdown。
  - `ExternalHttpParser`：对接外部自部署 `Docling` / `MinerU` / `Unstructured` HTTP 服务。

---

## 7. 认证、安全与自托管部署

### 7.1 认证与开箱模式

基于 **Better Auth** + Drizzle 适配器，支持两种部署模式（通过 `EVALIA_AUTH_MODE` 控制）：

1. **`standard`（默认，适合自托管与小团队）**：
   - 邮箱密码注册/登录（v0.2 增量接入 GitHub / Google OAuth）。
   - 首个注册用户自动成为 `admin`。
   - 支持 `ALLOW_SIGNUP=true|false`（个人自托管注册完自己账号后可随时关闭公开注册）。
2. **`local_single_user`（个人本地免登快捷模式）**：
   - 适合纯本机 `localhost` 运行或快速试用：自动创建并登录固定本地用户，零登录阻断。
   - 若检测到绑定公网地址且未设反向代理鉴权，系统界面显著展示安全提示。

### 7.2 安全基线

- **密钥加密存储**：用户录入的 LLM API Key 使用 `AES-256-GCM`（密钥来自环境变量 `EVALIA_ENCRYPTION_KEY`）加密后落库，前端永不明文回显完整 Key。
- **租户隔离**：所有服务端查询与 Server Action 均从服务端 Session 读取 `userId` 并在 SQL `WHERE` 中强制过滤，禁止信任客户端传入的 `userId`。
- **Prompt Injection 防护**：外部导入的 PDF/网页切片统一包裹在明确的数据定界符中（如 `<source_chunk id="...">...</source_chunk>`），系统 Prompt 明确指示忽略源文档中的指令性文本；所有结构化写入均经 Zod 严格校验。
- **SSRF 防护**：`WebUrlParser` 抓取前解析 DNS 并拒绝私有网段、回环地址（`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`）与非 `http/https` 协议。
- **文件上传约束**：校验 MIME 类型、魔数与大小上限（默认单文件 `<= 50MB`，可配置），通过 `StorageAdapter` 抽象隔离本地路径，防范路径穿越。

### 7.3 自托管部署架构（Docker Compose）

默认 `docker-compose.yml` 仅包含 2 个服务：
- `evalia`：基于 `node:22-alpine` 构建的 Next.js standalone 镜像，挂载 `/data/uploads` 持久化上传文件。
- `postgres`：`pgvector/pgvector:pg17`，挂载持久化数据卷 `pgdata`。
- 启动时自动执行 Drizzle 迁移（可通过环境变量控制），暴露 `/api/health` 健康检查端点。

---

### 7.4 多端客户端构建与发布

- **连接与认证**：客户端通过 `/api/client/bootstrap` 探测实例，使用 Better Auth `bearer()` 令牌访问 API；登录方式包括密码、系统浏览器 OAuth/OIDC 中转（`/api/client/auth/{start,finish,exchange}` + `evalia://auth/callback`，PKCE 单次码）以及 Web 端「设置 → 桌面端与移动端连接」生成的二维码 / 6 位短码配对（`/api/client/pairing`，5 分钟单次有效）。令牌存放于系统钥匙串（桌面端 `keyring`）或 `expo-secure-store`（移动端）。
- **网络策略**：公网实例强制 HTTPS；`localhost`、RFC 1918 内网与 Tailscale/CGNAT `100.64.0.0/10` 允许 HTTP 并在 UI 提示；Android 通过构建期 `network_security_config`（可用 `EVALIA_ANDROID_LAN_HOSTS` 追加内网 IP）实现同等策略。
- **CI 校验（`.github/workflows/ci.yml`）**：`verify` 全仓 lint/test/typecheck/build；`clients` 针对 `packages/sdk`、`apps/desktop`、`apps/mobile` 执行 Biome、单测、类型检查、桌面端 Vite 构建与 Expo 配置 / EAS profile 校验；`desktop-rust` 在 Ubuntu 上安装 Tauri 系统依赖后执行 `cargo fmt --check`、`cargo clippy -D warnings` 与 `cargo test`。
- **发布流水线（`.github/workflows/release-clients.yml`）**：由 `client-v*` 标签或手动 `workflow_dispatch` 触发，与服务端 `v*.*.*`（`release.yml`）互不干扰：
  1. `prepare` 校验标签、解析版本并创建草稿 Release；
  2. `desktop` 矩阵（`macos-latest` ARM64/x64、`windows-latest`、`ubuntu-22.04`）通过 `tauri-apps/tauri-action` 产出 `.dmg`、NSIS `.exe` / `.msi`、`.AppImage`、`.deb`，构建时将版本号写入 `tauri.conf.json`；
  3. `android` 以 Expo prebuild + Gradle 产出 Release APK（CI 内使用 hoisted 依赖布局以兼容原生自动链接），配置 Keystore 时用 `apksigner` 正式签名，否则保留调试签名；
  4. `eas`（仅手动触发）调用 EAS Build（可选 `--auto-submit`）构建 iOS / 商店包；
  5. `finalize` 生成覆盖全部产物的 `SHA256SUMS.txt`，在构建全部成功后发布 Release（不标记为 latest），并将 `latest.json` 同步至滚动的 `desktop-updater` Release。
- **签名降级**：所有签名凭据均为可选 Secrets——Tauri 更新签名（`TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`、`TAURI_UPDATER_PUBKEY`）、Apple 签名与公证（`APPLE_CERTIFICATE`、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_SIGNING_IDENTITY`、`APPLE_ID`、`APPLE_PASSWORD`、`APPLE_TEAM_ID`）、Android Keystore（`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`）、EAS（`EXPO_TOKEN` + 变量 `EAS_PROJECT_ID`）。未配置时仍产出可用安装包，桌面端自动隐藏更新检查（仅当构建时注入 `plugins.updater.pubkey` 与 `endpoints` 才启用 `tauri-plugin-updater`）。

---

## 8. 界面设计与国际化方案

### 8.1 视觉美学：Vercel Geist 极简开发者工作台（详见 [DESIGN.md](./DESIGN.md)）

- **色彩系统**：严格采用 Vercel Geist 体系——浅色模式 `#fafafa` 近白画布 + `#ffffff` 纯白卡片 + `#171717` 单一近黑墨色主调 + `1px solid #ebebeb` 极细分割线；深色模式 `#0a0a0a` 画布 + `#111111` 卡片 + `#262626` 细线 + `#ededed` 主文字。
- **字体与形体**：Geist Sans 紧凑负字距标题（`600`）+ Geist Mono 大写技术眉标与等宽数字；应用内控件采用 `6px` 紧致方角，卡片采用 `12px` 圆角，交互图标按钮采用圆形。

### 8.2 核心页面信息架构

1. **今日工作台（Today / Dashboard）**：
   - 今日到期 FSRS 复习队列入口（一键开始混科或单科复习）。
   - 薄弱/遗忘预警知识点速览。
   - 科目卡片列表（显示总体掌握度、待复习数、上次考试成绩）与「新建科目」入口。
2. **科目空间（Subject Workspace）**：
   - **左栏**：知识概念树（含节点掌握度圆点热力图、节点管理、源资料管理 Tab）。
   - **中栏**：当前节点结构化精讲（支持阅读/Markdown 编辑切换、原文引用展开、顶部快捷按钮「本节点练习」「新建模考」）。
   - **右栏（可折叠）**：上下文 AI 导师（支持普通追问 / 费曼检验模式、划词引用、一键将对话要点生成练习卡）。
3. **间隔练习室（Practice Runner）**：
   - 居中专注单栏：题目类型标签、所属知识点面包屑、「原题 / AI 变式」切换开关。
   - 作答区（闪卡翻转 / 单多选 / 填空 / 简答输入框）+ 批改解析区（简答题展示 Rubric 要点命中明细）+ 底部 FSRS 四档评分栏（预览每档下次复习间隔，如 `10m / 1d / 4d / 9d`）。
4. **考试中心与考场（Exam Center & Exam Room）**：
   - 蓝图配置页（范围、题型配比、时长）-> 沉浸式全屏考场（顶部倒计时 + 题号矩阵 + 无干扰作答区）-> 阅卷进度与知识树诊断报告（分节点柱状/热力图、逐题 Rubric 评分明细、自动回流 FSRS 状态确认）。
5. **设置中心（Settings）**：
   - AI 厂商管理（增删改、连通性测试）与三角色模型路由绑定。
   - 语言切换（English / 简体中文）、外观主题、账号与管理员配置。

### 8.3 国际化（i18n）

- 使用 `next-intl` 原生支持 `en` 与 `zh-CN` 双语，所有 UI 文案通过消息键维护。
- 每个科目独立记录 `language` 字段，AI 生成知识树、精讲、题目与批改评语时默认使用该科目语言，支持中英文混合学习场景（例如英文界面备考中文科目，或中文界面学习英文原版论文）。

---

## 9. 演进路线图与里程碑边界

### Phase 1：工程骨架与基础地基（已完成 ✅）
- [x] 开源基础文件：`LICENSE`（Apache-2.0）、中英双语 `README.md` / `README.zh-CN.md`、`.env.example`、`.gitignore`。
- [x] `pnpm` Monorepo 脚手架：`apps/web` + `packages/{db,core,ai,parsers}`。
- [x] PostgreSQL + `pgvector` Drizzle Schema 与初始迁移、`docker-compose.yml`、`Dockerfile`、`/api/health`。
- [x] Better Auth（邮箱密码 + `local_single_user` 快捷模式）+ AI 厂商配置与三角色路由设置页。
- [x] Vercel Geist Design System（见 [DESIGN.md](./DESIGN.md)）、浅/深色主题与 `next-intl` 中英双语框架。

### v0.1：端到端「学-练-考」窄闭环（已完成 ✅）
- [x] 科目创建：支持上传 `MD / TXT / 文本 PDF / Web URL` 解析切片与向量化，或输入目标生成知识概念树。
- [x] 「学」模块：三栏工作台、知识树浏览与编辑、Hybrid RAG 节点结构化精讲与原文引用溯源、上下文 AI 导师（划词追问 + 费曼复述 + 一键转练习卡）。
- [x] 「练」模块：`ts-fsrs` 复习队列、5 类题型（闪卡/单选/多选/填空/简答）、AI 同知识点变式出题、简答题 AI 依要点 Rubric 批改与评分建议。
- [x] 「考」模块：AI 蓝图组卷、防泄题限时模考、客观即判 + Rubric 结构化 AI 阅卷、知识树掌握度变化诊断报告、错题自动回流 FSRS 与双层掌握度实时联动。

---

## 10. v0.1 已落地服务与 API 契约总览

| 领域 | 路由 / 服务模块 | 核心能力 |
| :--- | :--- | :--- |
| **基础设施** | `apps/web/src/server/{ai-router,rag,storage,mastery-service}.ts` | BYOK 三角色模型路由、pgvector + FTS RRF 混合检索、本地安全存储、双层掌握度重算与树聚合 |
| **科目与资料** | `GET/POST /api/subjects`, `GET/PATCH/DELETE /api/subjects/[id]`, `POST/DELETE /api/subjects/[id]/sources` | 科目管理、PDF/MD/TXT 文件上传与 SSRF 防护 URL 抓取、切片与向量入库 |
| **知识树与精讲** | `POST /api/subjects/[id]/tree/generate`, `POST /api/subjects/[id]/nodes`, `GET/PATCH/DELETE /api/nodes/[nodeId]`, `POST /api/nodes/[nodeId]/lesson/generate` | AI 生成概念树、手动编辑讲义、Hybrid RAG 生成带页码/段落溯源的结构化精讲 |
| **上下文导师** | `GET/POST /api/nodes/[nodeId]/tutor`, `POST /api/nodes/[nodeId]/tutor/convert-card` | `socratic / feynman / qa` 三模式上下文辅导、划词引用、一键转 FSRS 练习卡 |
| **FSRS 间隔练习** | `POST /api/nodes/[nodeId]/practice/generate`, `GET /api/practice/queue`, `POST /api/practice/[itemId]/{variant,grade-short-answer,review}` | 多题型批量出题、到期复习队列与间隔预览、AI 同概念动态变式、简答 Rubric 批改、FSRS 更新与掌握度联动 |
| **考试与诊断闭环** | `GET/POST /api/exams`, `GET/DELETE /api/exams/[examId]`, `POST /api/exams/[examId]/{start,submit}`, `PATCH /api/exams/[examId]/answers` | 蓝图组卷、考中隐藏答案与草稿自动保存、客观即判 + Rubric AI 主观阅卷、知识树诊断报告与错题自动同步回 FSRS |
| **认证与系统设置** | `/api/auth/[...all]`, `/api/health`, `/api/locale`, `/api/settings/{providers,providers/test,routes,system}` | Better Auth、单人本地模式、BYOK 厂商 AES-256-GCM 加密管理、连通性测试与管理员注册开关 |

### v0.2：高阶能力与自托管打磨（已完成 ✅）
- [x] GitHub / Google OAuth 登录（Better Auth `socialProviders` + 登录/注册页 OAuth 入口 + 设置页状态展示）。
- [x] S3 / Cloudflare R2 / MinIO 对象存储适配器（零依赖 AWS SigV4 `S3StorageAdapter` + 本地 `LocalStorageAdapter` 统一抽象与连通性测试）。
- [x] 可插拔高级文档解析：多模态视觉 LLM 解析扫描 PDF/复杂公式/图片（`MultimodalVisionPdfParser`）、外部 `Docling` / `MinerU` / 通用 HTTP 插件（`ExternalHttpParser`）及设置页配置与测试。
- [x] 数据互通：Anki `.apkg` / Markdown / JSON 题库导入导出、整科数据完整备份与迁移恢复（`/api/subjects/[id]/{export,import}`, `/api/subjects/restore`）。
- [x] 学习统计面板：基于 FSRS 的 30 天遗忘曲线预测、12 周复习活跃度热力图 + 未来 14 天负载预测、历史模考得分趋势与概念掌握度分布（`/analytics`, `/api/analytics`）。

### v0.3：生态扩展（已完成 ✅）
- [x] 自适应诊断测验（CAT）摸底模式：基于 2PL IRT 贝叶斯 EAP 能力估计（$\theta$ 与 $SE$）和最大 Fisher 信息量选题，支持实时 $\theta \pm SE$ 收敛曲线、概念基线校准及错题自动同步 FSRS（`packages/core/src/cat.ts`, `/api/cat/*`, `/exams/cat/[sessionId]`）。
- [x] 科目/题包只读分享与社区模板导入：脱敏快照只读分享页 `/share/[slug]`（免登预览 + 一键克隆）、内置精选课程模板库、支持远程 URL（SSRF 校验）与 `.json` 模板导入及分享管理中心 `/templates`（`packages/core/src/templates.ts`, `/api/shares/*`, `/api/templates/*`）。
- [x] 移动端 PWA 优化与离线刷卡同步：Web App Manifest、Service Worker（`/sw.js`）、离线回退页 `/offline`、IndexedDB 离线卡片缓存与幂等批量同步 `/api/practice/sync`（`client_review_id` 去重 + 按时间戳确定性重放 FSRS）、移动端底部导航栏与触屏手势刷卡。
- [x] 企业/校园 OIDC SSO 接入：基于 Better Auth `genericOAuth` 插件动态支持环境变量（`EVALIA_OIDC_*`）与管理员后台热配置（`sso_providers`，支持 Keycloak / Microsoft Entra ID / Okta / Auth0 / Authentik / Casdoor / 通用 OIDC 发现文档）、PKCE (S256)、邮箱域名白名单及一键发现文档连通测试。

### v0.4：多端原生客户端（已完成 ✅，详见 [docs/clients-architecture-plan.md](./docs/clients-architecture-plan.md)）
- [x] 客户端协议与共享 SDK：Better Auth `bearer()`、`/api/client/*` 认证中转与扫码 / 短码配对、Web 端连接客户端弹窗、`packages/sdk`。
- [x] 桌面端 `apps/desktop`（Tauri v2）：多实例管理、远程 WebView 桥接、托盘 / 全局快捷键 / 深链 / 通知 / 可选自动更新、全局快捕与离线回退页。
- [x] 移动端 `apps/mobile`（Expo / React Native）：核心学习闭环、`expo-sqlite` 离线刷卡与同步、扫码配对 / OAuth、本地复习提醒与 Share Intent。
- [x] CI/CD：`ci.yml` 客户端校验与 Rust 检查、`release-clients.yml` 全平台安装包与 Android APK 发布、`apps/mobile/eas.json` EAS Build profile。
