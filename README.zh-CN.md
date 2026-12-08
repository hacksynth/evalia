<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/brand/logo-dark.svg">
    <img src="./docs/images/brand/logo.svg" alt="Evalia" height="64">
  </picture>
</h1>

[![CI](https://github.com/hacksynth/evalia/actions/workflows/ci.yml/badge.svg)](https://github.com/hacksynth/evalia/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/hacksynth/evalia?display_name=tag)](https://github.com/hacksynth/evalia/releases)
[![GHCR](https://img.shields.io/badge/ghcr.io-hacksynth%2Fevalia-171717?logo=docker&logoColor=white)](https://github.com/hacksynth/evalia/pkgs/container/evalia)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)

**开源的 AI 原生「学、练、考」一体化平台。**

[English](./README.md) · [系统架构](./ARCHITECTURE.md) · [前端设计规范](./DESIGN.md) · [更新日志](./CHANGELOG.md)

![Evalia 三栏学习工作台](./docs/images/zh-CN/study-workspace.png)

---

## 核心特性

传统学习流被割裂在阅读器、笔记软件、Anki 闪卡与刷题网站之间。**Evalia** 以一棵带原文溯源的 **知识概念树（Knowledge Concept Tree）** 为统一锚点，将「学、练、考」串成遗忘感知的完整闭环：

- **双入口知识建模与高级解析**：支持上传 `PDF` / 图片 / `Markdown` / `TXT` / `网页 URL`，内置文本解析外还支持 **多模态视觉 LLM**（扫描 PDF / 复杂 LaTeX 公式）与外部 **Docling / MinerU** HTTP 插件；也支持直接输入学习或备考目标由 AI 生成知识大纲。
- **学（Learn）**：节点级结构化精讲（支持 Markdown / KaTeX 公式 / 代码高亮 / Mermaid）+ 上下文 AI 导师（划词追问、费曼复述检验、薄弱点一键转为练习卡）。
- **练（Spaced Practice）**：基于 `ts-fsrs` 的间隔重复调度，覆盖闪卡、单/多选、填空与简答，支持 **AI 同知识点动态变式重出**防机械背诵，以及简答题 Rubric 要点批改。
- **考（Exams）与 CAT 自适应摸底**：支持 AI 蓝图限时模考与 Rubric 结构化 AI 阅卷，以及基于 **2PL IRT 的 CAT 自适应诊断测验**（实时 $\theta \pm SE$ 收敛曲线、概念掌握度基线校准与错题自动回流 FSRS）。
- **只读分享与社区模板库**：一键生成脱敏只读科目/题包分享链接（`/share/<slug>`，免登预览与克隆），内置精选课程模板并支持通过 `.json` 或远程 URL 导入社区学习包（`/templates`）。
- **移动端 PWA 与离线刷卡同步**：支持安装为 PWA 应用、移动端底部导航与手势刷卡、IndexedDB 本地离线卡片缓存，断网刷卡恢复联网后自动幂等同步 FSRS 状态。
- **极简自托管与企业/校园 OIDC SSO**：默认仅需 `Docker Compose` 2 个容器（`evalia` + `pgvector/pgvector:pg17`），可选 GitHub/Google OAuth、**企业/校园 OIDC SSO**（Keycloak / Entra ID / Okta / Auth0 / Authentik / Casdoor / 通用 OIDC，支持 PKCE 与域名白名单）及本地/S3/R2/MinIO 存储。
- **数据互通与学习统计**：支持 Anki `.apkg` / Markdown / JSON 题库导入导出、整科数据备份与迁移恢复，并提供 30 天遗忘曲线预测、复习负载热力图与历史模考趋势面板。
- **BYOK 多厂商分角色路由**：原生支持 OpenAI、Anthropic、Google Gemini、OpenAI 兼容网关（DeepSeek / OpenRouter）及本地 Ollama，可为 `reasoning` / `fast` / `embedding` 分别指定模型。

## 界面预览

| **学 — 知识概念树、结构化精讲与上下文 AI 导师** | **练 — FSRS 间隔复习与 AI 动态变式批改** |
| :---: | :---: |
| ![三栏学习工作台](./docs/images/zh-CN/study-workspace.png) | ![间隔练习室](./docs/images/zh-CN/spaced-practice.png) |

| **考 — Rubric 结构化阅卷与知识树诊断（深色模式）** | **统计 — 30 天遗忘曲线预测与复习热力图** |
| :---: | :---: |
| ![考后诊断报告](./docs/images/zh-CN/exam-diagnostics.png) | ![学习统计面板](./docs/images/zh-CN/learning-analytics.png) |

## 快速自托管（Docker Compose）

### 方式一：直接拉取预构建多架构镜像（GHCR，推荐）

```bash
cp .env.example .env
# 请先在 .env 中设置 BETTER_AUTH_SECRET 与 EVALIA_ENCRYPTION_KEY（openssl rand -hex 32）；
# 生产模式下仍使用占位密钥将拒绝启动
docker compose -f docker-compose.ghcr.yml up -d
```

### 方式二：从源码本地构建

```bash
cp .env.example .env
# 请先在 .env 中设置 BETTER_AUTH_SECRET 与 EVALIA_ENCRYPTION_KEY（openssl rand -hex 32）；
# 生产模式下仍使用占位密钥将拒绝启动
docker compose up -d
```

容器启动时会自动执行 Drizzle 数据库迁移（`EVALIA_AUTO_MIGRATE=true`）。访问 [http://localhost:3000](http://localhost:3000)，首个注册用户自动成为管理员；若仅在本机个人体验，可在 `.env` 中设置 `EVALIA_AUTH_MODE=local_single_user` 免登使用（切勿暴露至公网）。

## 构建制品与发布（Release Artifacts）

每次发布版本标签（`v*.*.*`）会自动通过 GitHub Actions 生成并发布：
- **多架构容器镜像**（`linux/amd64` / `linux/arm64`）：`ghcr.io/hacksynth/evalia:latest`（附带 SBOM 与 provenance 证明）
- **独立运行压缩包**：`evalia-v<version>-standalone.tar.gz`（含 Next.js standalone 服务、PWA 静态资源、Drizzle SQL 迁移与 `start.sh`）
- **社区精选模板目录**：`evalia-v<version>-templates.json`
- **完整性校验文件**：`SHA256SUMS.txt`

本地一键打包构建制品：

```bash
pnpm build && pnpm release:artifacts
```

## 本地开发

```bash
# 需要 Node.js >= 20 与 pnpm
pnpm install
cp .env.example .env

# 启动 PostgreSQL + pgvector
docker compose up -d postgres

# 推送数据库表结构
pnpm db:push

# 启动开发服务器
pnpm dev
```

## Monorepo 目录结构

```text
evalia/
├── apps/web/             # Next.js App Router 前端界面与 API 路由
├── packages/db/          # Drizzle Schema (PostgreSQL + pgvector)、密钥加密与数据库异步队列
├── packages/core/        # FSRS 调度封装、双层掌握度算法与客观判分引擎
├── packages/ai/          # BYOK 模型注册、分角色路由与 Zod 结构化输出协议
└── packages/parsers/     # 可插拔 DocumentParser 接口与 MD/TXT/URL/PDF 内置解析器
```

## 相关文档与开源协议

- [CHANGELOG.md](./CHANGELOG.md) · [CONTRIBUTING.md](./CONTRIBUTING.md) · [SECURITY.md](./SECURITY.md)
- 采用 [Apache-2.0](./LICENSE) 开源协议。
