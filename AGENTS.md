# Learning Center 项目协作规范（v2 Monorepo）

本文件适用于仓库根目录及其所有子目录。本项目采用与 `simple-notion` 完全对齐的 `pnpm` Monorepo 技术栈与视觉设计规范。

## 项目定位与技术栈

- 本地优先的个人 EPUB 深度阅读与 AI 学习 Web App，单用户私密自部署，关闭公开注册。
- **工程管理**：`pnpm workspaces` + TypeScript 严格模式（`packages/shared`、`packages/foliate-engine`、`apps/server`、`apps/web`）。
- **前端（`apps/web`）**：React 19、Vite、React Router 7、Tailwind CSS v4、shadcn/ui（Radix）、`lucide-react`、`sonner`、TanStack Query v5、Zustand（仅轻量 UI 状态）、`react-resizable-panels`、Foliate.js、`@xyflow/react`。
- **后端（`apps/server`）**：Hono（`@hono/node-server` + `@hono/zod-validator`）、Prisma 7（`@prisma/adapter-better-sqlite3` + SQLite WAL）、Better Auth、PiAgent（`@earendil-works/pi-agent-core`）、MCP Server。
- 所有新增文案默认使用简体中文，技术标识、协议名和代码除外。

## 核心架构约定

1. **严格前后端分离与单一契约源**
   - `apps/web` 不得导入服务端代码、Prisma Client 或 Node 专用模块。
   - 前后端请求体、响应 DTO 与共享常量统一在 `packages/shared` 用 Zod 定义。
   - `foliate-js` 的构建期补丁统一封装在 `packages/foliate-engine`，保持 `apps/web/vite.config.ts` 简洁。

2. **细粒度 REST + TanStack Query + 轻量 Zustand**
   - 全部服务端状态（书籍、书单、高亮、评论、术语、讨论、思维导图、资源、对话、偏好设置）均通过细粒度 REST API + TanStack Query 管理，不再使用整包快照同步。
   - Zustand（`apps/web/src/stores/ui-store.ts`）只存轻量前端 UI 状态（侧栏折叠、主题、右侧面板选中、移动端抽屉）。

3. **安全、单人鉴权与密钥加密**
   - 公开注册彻底禁用（Better Auth `disableSignUp: true` + 路由拦截 `/api/auth/sign-up*` 返回 403）。
   - 除 `/api/health`、`/api/auth/*` 与令牌鉴权的 `/api/public/book-shares/*` 外，所有 `/api/*` 接口均强制校验 Better Auth Session 或 MCP Bearer Token。
   - AI 供应商 API Key、Jina Key、COS SecretKey 一律使用 AES-256-GCM 加密存库，绝不下发明文到浏览器。

4. **数据持久化与 v1 无缝迁移**
   - Prisma SQLite（WAL）是结构化数据唯一权威；大文件（EPUB、封面、搜索索引、知识图谱图片）存储在 `DATA_DIR`。
   - 首次启动自动执行 `migrateV1DataIfNeeded`，先在线备份 v1 数据库再事务无损迁入 v2。

5. **视觉与交互设计系统（对齐 `simple-notion`）**
   - 应用外壳遵循 `apps/web/src/index.css` 中的暖中性语义 CSS tokens（支持浅色/深色模式），不使用硬编码灰阶或刺眼蓝色 focus ring。
   - 阅读纸张主题（21 套预设，由 `resolveReaderStyle` 解析）与应用浅色/暗色模式保持完全独立。
   - 阅读器生命周期按 `book.id` 稳定挂载，翻页快捷键 `←/↑` 与 `→/↓` 在输入框中不劫持，评论保存支持 `Cmd/Ctrl + Enter`。

## 常用验证命令

```bash
pnpm build
pnpm typecheck
pnpm test
```

## Git 与发布

- 不提交 `data/`、`.env`、`node_modules`、`dist/`、`apps/server/generated`、SQLite 文件或密钥。
- 提交前检查 `git status`、`git diff --check` 并运行 `pnpm build && pnpm typecheck && pnpm test`。
- 对于范围清晰的小改动或确认实现无误且本地验证通过的改动，可直接提交并 `git push` 到远端 `main`；每次 push 后必须持续跟踪 GitHub Actions CI（`gh run watch` 等）直至验证、构建与生产部署全部完成并确认结果。
- 若多个会话在同一分支上连续 push 触发多次 GitHub CI，新改动应取消此前尚未完成的旧 CI run（workflow 自动取消或手动 `gh run cancel`），由最新一次 CI 统一携带先前提交完成验证与部署；盯到部署完成后汇报结果，并同步告知其他相关会话其改动已随本次部署一并上线。
- 合并到 `main` 后通过 GitHub Actions 验证并按镜像 digest 部署至生产环境，部署保留既有 `/data` 卷并自动完成 v1→v2 数据迁移。
