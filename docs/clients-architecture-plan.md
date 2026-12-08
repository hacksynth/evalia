# Evalia 多端客户端架构设计与实施计划

> 本文档固化了 Evalia 多端客户端支持的核心架构决策，作为 **桌面端（macOS / Windows / Linux）** 与 **移动端原生客户端（iOS / Android）** 四阶段落地的工程蓝图。

---

## 1. 已对齐的核心决策总览

| 决策维度 | 最终方案 |
| :--- | :--- |
| **目标客户端形态** | 桌面端（macOS / Windows / Linux）+ 移动端原生客户端（iOS / Android） |
| **后端连接模式** | 远程自托管服务模式：多实例管理与切换（复用现有 PostgreSQL + pgvector + AI 路由 + OIDC SSO），辅以端侧离线缓存与同步 |
| **技术栈选型** | **混合最佳实践**：桌面端采用 **Tauri v2**（复用完整 Web 工作台 + 原生桥接）；移动端采用 **Expo / React Native**（原生体验、复用 `@evalia/core`、避开 App Store 4.2 套壳拒审） |
| **移动端一期（MVP）范围** | 核心学习闭环：多实例/登录、科目与知识树精讲阅读、AI 导师对话、FSRS 间隔刷卡（含离线同步）、学习统计总览、资料快传；模考 / CAT / 管理员系统设置放二期 |
| **认证与会话机制** | Better Auth `bearer()` 令牌 + 服务端中转深链（`evalia://auth/callback`，免改第三方 IdP 回调白名单）+ Web 端扫码/短码配对登录 |
| **离线深度** | **渐进式离线**：移动端使用 `expo-sqlite` 缓存待复习练习队列、已读精讲文档与离线刷卡队列（`@evalia/core` 端侧判分与 FSRS 调度，联网自动幂等同步至 `/api/practice/sync`）；桌面端复用 Web 离线缓存与本地断网回退页 |
| **原生系统能力** | 多实例管理与切换、本地 FSRS 定时复习提醒通知（免中心化推送服务器）、桌面端系统托盘/全局快捷键/深链/自动更新、移动端 Share Sheet 与桌面端全局快捕/文件拖拽导入 |
| **网络安全策略** | 公网实例强制 HTTPS；允许内网/局域网 HTTP（`localhost`、RFC1918 私有网段、Tailscale/CGNAT `100.64.0.0/10`）并在 UI 显式提示非加密风险 |
| **构建与发布渠道** | GitHub Releases 自动构建桌面安装包（DMG / NSIS / AppImage / deb）与 Android APK，签名/公证/Tauri 自动更新凭据按可选 Secrets 优雅降级；iOS 与应用商店通过 EAS Build 按需触发 |

---

## 2. 总体架构与 Monorepo 目录规划

```mermaid
flowchart TB
  subgraph Clients["客户端层"]
    Desktop["apps/desktop (Tauri v2)\nmacOS / Windows / Linux\n本地多实例壳 + 远程 WebView + 原生桥"]
    Mobile["apps/mobile (Expo / React Native)\niOS / Android\n原生学习闭环 + SQLite 离线 + Share Sheet"]
  end

  subgraph Shared["共享 TypeScript 层"]
    SDK["packages/sdk (@evalia/sdk)\n强类型 API 客户端、实例连接校验、网络策略、配对与 OAuth PKCE"]
    Core["packages/core (@evalia/core)\nFSRS 调度、客观题判分、离线回放、掌握度计算"]
  end

  subgraph Backend["服务端（现有 apps/web 增强）"]
    Auth["Better Auth (+ bearer 插件)\nCookie & Bearer 双通道"]
    ClientAPI["/api/client/*\nbootstrap / auth handoff / QR pairing"]
    ExistingAPI["现有 REST API\nsubjects / nodes / practice / analytics"]
  end

  Desktop --> SDK
  Desktop -->|WebView 加载远程实例 + Native Bridge| ExistingAPI
  Mobile --> SDK
  Mobile --> Core
  SDK -->|HTTPS / LAN HTTP + Bearer Token| Auth
  Auth --> ClientAPI
  Auth --> ExistingAPI
```

### Monorepo 扩展结构

沿用现有 [pnpm-workspace.yaml](../pnpm-workspace.yaml)（`apps/*`、`packages/*`）：

```text
evalia/
├── apps/
│   ├── web/                # 现有 Next.js 全栈应用（新增 /api/client/*、Bearer 支持、扫码绑定 UI）
│   ├── desktop/            # [新增] Tauri v2 桌面端（Rust 壳 + 本地引导/设置/快捕/离线回退 Vite UI）
│   └── mobile/             # [新增] Expo (React Native) 移动端（Expo Router + expo-sqlite + Share Intent）
├── packages/
│   ├── core/               # 现有领域算法（复用于移动端离线 FSRS / 判分 / 同步批次规范化）
│   ├── sdk/                # [新增] 跨端客户端 SDK（实例管理类型、URL 安全校验、认证/配对、强类型 API）
│   ├── db/                 # 现有 Drizzle Schema（新增 client_auth_codes 一次性授权/配对码表）
│   ├── ai/                 # 现有 AI 路由
│   └── parsers/            # 现有文档解析器
```

> **提示**：`pnpm -r test` / `pnpm -r typecheck` 与 CI 需保证 `apps/desktop`（TS 前端部分）、`apps/mobile`（TS 类型检查）和 `packages/sdk`（单元测试）均可在标准 Node 环境下完成校验；原生编译任务支持本地 Linux/Android 构建并在 GitHub Actions 专用矩阵中覆盖全平台。

---

## 3. 分阶段详细技术设计

### 阶段一：后端客户端协议、认证体系与 `@evalia/sdk`

#### 3.1 数据库扩展（[packages/db/src/schema.ts](../packages/db/src/schema.ts)）

新增 `client_auth_codes` 表（Drizzle 迁移 `0003_client_auth_codes.sql`，自动随 `EVALIA_AUTO_MIGRATE=true` 执行）：

- `id`: `uuid` PK
- `codeHash`: `text` unique（仅存 SHA-256 哈希，不存明文授权码）
- `kind`: `enum('oauth_handoff', 'qr_pairing')`
- `userId`: `text` FK -> `users.id` (cascade delete)
- `codeChallenge`: `text` nullable（OAuth 深链 PKCE S256 挑战值）
- `deviceLabel`: `text` nullable（配对时记录设备名）
- `expiresAt`: `timestamp`（`oauth_handoff` 60 秒；`qr_pairing` 5 分钟）
- `consumedAt`: `timestamp` nullable（单次使用，兑换即标记消费）
- `createdAt`: `timestamp`

#### 3.2 Better Auth Bearer 通道（[apps/web/src/server/auth.ts](../apps/web/src/server/auth.ts)）

- 在 `createAuthInstance()` 中启用 Better Auth 内置 `bearer()` 插件。
- 现有 35+ API 路由统一调用 `getCurrentUser()` -> `authInstance.api.getSession({ headers: await headers() })`，启用 `bearer()` 后无需逐一改造业务路由即可自动识别 `Authorization: Bearer <token>`。
- 仅对 `/api/client/*` 与 `/api/health` 为桌面本地壳 origin（`tauri://localhost`、`http://tauri.localhost`）输出受控 CORS 头，避免放开全局通配 CORS。

#### 3.3 新增服务端接口（`apps/web/src/app/api/client/*`）

| 接口 | 方法 | 鉴权 | 作用 |
| :--- | :--- | :--- | :--- |
| `/api/client/bootstrap` | `GET` | 公开 | 返回 `service`、`version`、`protocolVersion`、`authMode`、`signupAllowed`、`oauthProviders`、`ssoProviders`、`pairingEnabled`（与 `/login` 页面公开信息等价，不暴露 DB/存储内部诊断信息） |
| `/api/client/auth/start` | `GET` | 公开 | 客户端拉起系统浏览器认证入口，校验 `provider`、`state`、`code_challenge`，写入短期 httpOnly Cookie 后重定向至 Better Auth OAuth/OIDC 流程 |
| `/api/client/auth/finish` | `GET` | 浏览器 Session | IdP 回调成功后由服务端签发 60 秒单次 `oauth_handoff` 码，302 跳转至 `evalia://auth/callback?code=...&state=...`（**无需自托管用户在 Google/Keycloak/Entra 中添加 `evalia://` 回调白名单**） |
| `/api/client/auth/exchange` | `POST` | 公开（限流） | 客户端提交 `{ code, codeVerifier, deviceName }`，校验 PKCE 与单次码后签发 Better Auth 会话并返回 `{ token, expiresAt, user }` |
| `/api/client/pairing` | `POST` | 已登录用户 | Web 端生成 5 分钟有效的扫码配对载荷（`evalia://pair?server=<url>&code=<code>` + 6 位人工输入短码），供手机扫码或桌面端输入一键绑定 |
| `/api/client/pairing/redeem` | `POST` | 公开（严格限流） | 客户端提交 `{ code, deviceName }`，校验后返回 `{ token, expiresAt, user }` |
| `/api/client/session` | `GET` | Bearer / Cookie | 返回当前登录用户信息、实例版本与权限，用于客户端启动会话校验 |

#### 3.4 Web 端配套最小改动

- 在设置页 / 账号菜单增加「连接客户端 / 扫码登录」弹窗：调用 `POST /api/client/pairing` 展示二维码与 6 位短码、倒计时和一键刷新。

#### 3.5 共享 SDK（`packages/sdk`）

- **实例 URL 与网络安全校验器（`network-policy.ts`）**：
  - 规范化用户输入 URL（自动补全协议/去尾斜杠）；
  - 判定主机类型：`https`（安全）、`local_lan_http`（`localhost` / `127.0.0.1` / `::1` / `10.0.0.0/8` / `172.16.0.0/12` / `192.168.0.0/16` / `100.64.0.0/10` Tailscale CGNAT / `*.local` / `*.lan` / `*.ts.net`，允许并标记 `insecureLan: true` 用于 UI 警示）、`public_http`（默认拒绝）；
- **强类型 HTTP 客户端（`EvaliaClient`）**：
  - 自动注入 `Authorization: Bearer <token>` 与 `X-Evalia-Client` 标识；
  - 覆盖 MVP 全部接口：`bootstrap`、邮箱登录/注册、OAuth 交换、配对兑换、科目 CRUD、知识树与精讲读取/生成、AI 导师对话/转卡、FSRS 练习队列/提交/变式/简答批改/批量同步、学习统计、资料导入（URL/文本/文件 multipart）。
- **完整单元测试**：覆盖 URL 安全策略边界、PKCE 挑战生成、错误归一化与离线同步重试逻辑。

---

### 阶段二：桌面端客户端（`apps/desktop` — Tauri v2）

#### 2.1 双界面协作架构

1. **本地引导与管理壳（Bundled Vite + React UI，复用 Evalia Geist 视觉规范）**：
   - **多实例管理页**：添加/编辑/删除/切换 Evalia 服务器实例，支持输入 URL 自动探测 `/api/client/bootstrap`、展示版本与非 HTTPS 内网警告、支持 6 位配对码直连；
   - **全局快捕弹窗（Quick Capture Window）**：独立轻量浮窗，通过全局快捷键（默认 `Cmd/Ctrl + Shift + E`）随时唤起，支持粘贴链接/文本或拖拽 PDF/图片/Markdown 直接导入指定科目；
   - **断网回退页**：当远程实例不可达时自动切换至友好断网提示、重试与切换实例入口。
2. **远程工作台窗口（Tauri WebView 加载目标实例）**：
   - 连接实例后直接加载目标 Evalia 实例的完整 Web 工作台（100% 保留三栏学习、KaTeX/Mermaid、模考、CAT、管理设置）；
   - 通过 Tauri `initialization_script` 注入轻量 `window.__EVALIA_DESKTOP__` 桥接对象，实现：
     - 拦截 OAuth/OIDC 登录按钮改由系统默认浏览器打开 `/api/client/auth/start`（避免 Google OAuth 拦截 WebView），认证完成经 `evalia://auth/callback` 回到应用注入会话；
     - 文件拖拽上传与外部链接在系统浏览器打开；
     - 上报待复习到期时间给 Rust 主进程，驱动本地系统通知与托盘提示。

#### 2.2 Rust 主进程原生能力（`apps/desktop/src-tauri`）

- **实例持久化存储**：`tauri-plugin-store` 保存实例配置与上次活跃实例；敏感令牌使用系统凭据库（`keyring` / 隔离存储）。
- **系统托盘（Tray Icon）**：支持关闭窗口最小化到托盘、右键菜单展示「打开工作台 / 快速导入 / 切换实例 / 检查更新 / 退出」、动态更新今日待复习数量提示。
- **全局快捷键**：`tauri-plugin-global-shortcut` 唤起主窗口或快捕浮窗。
- **深链协议（`evalia://`）**：`tauri-plugin-deep-link` 处理 `evalia://auth/callback`、`evalia://pair` 与 `evalia://open?subject=...`，搭配 `tauri-plugin-single-instance` 将深链转发至已有窗口。
- **本地 FSRS 复习提醒**：`tauri-plugin-notification` 根据最近同步的待复习队列到期时间在后台定时触发系统提醒。
- **自动更新**：`tauri-plugin-updater` 对接 GitHub Releases 产出的 `latest.json`（仅在配置签名公钥时启用，否则优雅隐藏自动更新检查）。

---

### 阶段三：移动端原生客户端（`apps/mobile` — Expo / React Native）

#### 3.1 技术栈与导航结构

- **框架**：Expo SDK 52+、Expo Router（文件路由）、TypeScript、React Native Reanimated & Gesture Handler。
- **安全与存储**：
  - 凭据与多实例配置：`expo-secure-store`（iOS Keychain / Android Keystore，按 `instanceId` 隔离）；
  - 渐进式离线数据库：`expo-sqlite`（表结构：`cached_subjects`、`cached_nodes`、`cached_practice_items`、`pending_reviews`、`sync_meta`）。
- **信息架构（底部 4 Tab + 顶栏实例切换器）**：
  1. **学习（Subjects）**：科目列表（掌握度/待复习角标/离线可用标识） -> 知识概念树（可折叠层级 + 掌握度色点） -> 节点精讲阅读器（离线内置 KaTeX 渲染器 + 原文溯源引用抽屉 + 「问导师」入口）；
  2. **练习（Practice）**：FSRS 复习卡片室（支持闪卡翻转/左右手势、单选/多选/填空/简答、AI 同知识点变式、4 档 FSRS 评分预览）；断网时无缝切换读取 SQLite 缓存卡片，使用 `@evalia/core` 本地判分与 FSRS 状态推进，恢复联网自动批量提交 `/api/practice/sync`；
  3. **快传（Capture / Import）**：粘贴 URL / 文本、拍照扫描或选取本地 PDF/图片/Markdown 上传到指定科目；同时作为 **iOS Share Extension / Android Share Intent**（`expo-share-intent`）的落点页面；
  4. **统计与我（Analytics & Settings）**：30 天遗忘曲线/复习热力图摘要、多实例切换、本地复习提醒时间开关、离线缓存管理（查看占用/清理/手动立即同步）、安全登出。

#### 3.2 关键原生能力细节

- **登录与扫码配对**：
  - 首屏「连接服务器」：支持输入 URL、一键**扫码配对**（`expo-camera` 识别 Web 端 `evalia://pair?...` 二维码，一次扫码同时写入服务器地址并完成登录）；
  - 认证方式：邮箱密码直登、`local_single_user` 自动识别、GitHub/Google/企业 OIDC 通过 `expo-web-browser`（`ASWebAuthenticationSession` / Chrome Custom Tabs）+ `evalia://auth/callback` 完成 PKCE 换码。
- **富文本与公式离线渲染**：
  - 精讲正文与含公式题面采用轻量化离线 WebView 渲染容器（打包本地 KaTeX 字体与 Evalia Geist 浅/深色样式，断网 100% 正常排版复杂 LaTeX 与表格），普通纯文本卡片直接原生渲染以保证 60fps 滑卡流畅度。
- **本地 FSRS 通知提醒**：
  - `expo-notifications`：每次拉取或同步练习队列后，根据下一批到期卡片时间（结合用户设定的免打扰时段/每日提醒时间）在端侧自动重建本地通知计划，零中心化推送依赖。
- **内网 HTTP 合规配置**：
  - Android：`network_security_config.xml` 仅对 RFC1918 / `localhost` / CGNAT 允许明文流量，公网域名保持仅 HTTPS；
  - iOS：`Info.plist` 配置 `NSAllowsLocalNetworking: true`（允许局域网/本地 HTTP），并对 Tailscale 等私有地址提供明确提示与合规配置说明。

---

### 阶段四：CI/CD 自动化构建、发布与文档（✅ 已完成）

> 实现说明：客户端发布由 `client-vX.Y.Z` 标签或手动 `workflow_dispatch` 触发（与服务端 `vX.Y.Z` 标签分离，且客户端 Release 不标记为 latest）；Tauri 自动更新清单 `latest.json` 同步至滚动的 `desktop-updater` Release 作为固定更新地址；Android CI 构建使用 pnpm hoisted 依赖布局以兼容 Expo SDK 53 原生自动链接；Windows Authenticode 代码签名暂未接入（安装包未签名，SmartScreen 需手动放行）。

#### 4.1 GitHub Actions 流水线扩展

1. **CI 校验（[.github/workflows/ci.yml](../.github/workflows/ci.yml)）**：
   - 自动涵盖 `packages/sdk` 单元测试、`apps/desktop` 与 `apps/mobile` 的 `typecheck` 及 Biome lint。
2. **客户端构建与发布（新增 `.github/workflows/release-clients.yml`，与现有 [.github/workflows/release.yml](../.github/workflows/release.yml) 协同）**：
   - **桌面端矩阵**（`macos-latest` ARM64/x64、`windows-latest`、`ubuntu-22.04`）：使用 `tauri-apps/tauri-action` 产出 `.dmg`、`.exe` (NSIS) / `.msi`、`.AppImage`、`.deb`；
     - 若配置 `TAURI_SIGNING_PRIVATE_KEY` / Apple/Windows 签名 Secrets 则自动签名公证并生成 `latest.json` 自动更新清单；未配置时优雅降级产出可用安装包不中断发布。
   - **Android 构建**（`ubuntu-latest`）：通过 Gradle / Expo prebuild 产出 Release APK（未配置 Keystore Secret 时使用调试/临时签名或提示，配置后自动正式签名）上传至同一 GitHub Release 并追加至 `SHA256SUMS.txt`。
   - **iOS 与应用商店**：仓库提供完整 `apps/mobile/eas.json`（`development` / `preview` / `production` profile）与手动触发的 `workflow_dispatch` EAS Build 工作流，具备 Apple Developer / Google Play 凭据后一键提审 TestFlight / App Store / Play Console。

#### 4.2 文档更新

- ✅ 已完成：更新 [ARCHITECTURE.md](../ARCHITECTURE.md)、[README.md](../README.md) 与 [README.zh-CN.md](../README.zh-CN.md)，补充客户端下载安装说明、自托管内网/HTTPS 注意事项及本地开发调试指南。

---

## 4. 验证策略说明

- **本地开发环境验证（Linux + Rust + OpenJDK 17 + Android SDK）**：
  - 后端 API、Drizzle 迁移、Better Auth Bearer 与配对流程单测、`packages/sdk` 单元测试；
  - `apps/desktop`（Vite 前端 + Tauri Rust `cargo check` / Linux 构建）与 `apps/mobile`（Expo TypeScript 类型检查 + Android Gradle / APK 构建）；
  - 全仓 `pnpm lint`（Biome）与 `pnpm typecheck`。
- **云端 CI 验证（GitHub Actions / EAS Build）**：
  - macOS（ARM64/x64）与 Windows 桌面安装包编译打包、iOS 构建与全平台 Release 产物发布。

---

## 5. 执行里程碑

1. ✅ **Milestone 1 — 后端协议与共享 SDK**（已完成）：Drizzle 迁移 + Better Auth `bearer()` + `/api/client/*` 认证与扫码配对 + Web 绑定弹窗 + `packages/sdk` 及单元测试。
2. ✅ **Milestone 2 — 桌面端 Tauri v2 (`apps/desktop`)**（已完成）：Rust 主进程（托盘/快捷键/深链/通知/自动更新）+ 本地多实例/快捕/离线 UI + 远程 WebView 桥接。
3. ✅ **Milestone 3 — 移动端 Expo (`apps/mobile`)**（已完成）：Expo Router 核心学习闭环 + `expo-sqlite` 离线引擎与 `@evalia/core` 集成 + 扫码配对/OAuth + 本地通知 + Share Intent。
4. ✅ **Milestone 4 — CI/CD 发布流水线与文档**（已完成）：`release-clients.yml`、`eas.json`、`ci.yml` 集成及 README/架构文档更新。
