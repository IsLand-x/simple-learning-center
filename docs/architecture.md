# 架构（v2 Monorepo）

`simple-learning-center` v2 采用与 `simple-notion` 完全对齐的 `pnpm` Monorepo 前后端分离架构：

- **包管理与工程**：`pnpm workspaces` + TypeScript 严格模式（`tsconfig.base.json`）
- **前端（`apps/web`）**：React 19 + Vite + React Router 7 + Tailwind CSS v4 + shadcn/ui（Radix）+ `lucide-react` + `sonner` + TanStack Query v5 + Zustand（仅轻量 UI 状态）+ `react-resizable-panels` + Foliate.js + `@xyflow/react`
- **后端（`apps/server`）**：Hono（`@hono/node-server` + `@hono/zod-validator`）+ Prisma 7（`@prisma/adapter-better-sqlite3` + SQLite WAL）+ Better Auth（单人管理员初始化、关闭公开注册）+ PiAgent（`@earendil-works/pi-agent-core`）+ MCP Server
- **共享包**：
  - `packages/shared`：前后端唯一事实源，统一导出 Zod Schema 与 DTO 类型
  - `packages/foliate-engine`：独立封装 `foliate-js` Vite 兼容插件（srcdoc 通道、相邻章节预渲染、触屏选区防翻页）

## 目录结构

```text
├── apps/
│   ├── web/              # React 19 SPA 前端
│   └── server/           # Hono REST API + Prisma SQLite + Better Auth + PiAgent
├── packages/
│   ├── shared/           # 共享 Zod Schema 与 DTO 类型
│   └── foliate-engine/   # Foliate.js 构建期兼容补丁封装
├── Dockerfile            # 轻量 node:22-slim 多阶段镜像
└── docker-compose.yml    # 自部署配置
```

## 数据持久化与安全

- 结构化数据统一存储在 Prisma 管理的 SQLite（默认 `data/learning-center-v2.db`，WAL 模式），采用细粒度行级 REST API 替代旧版整包快照覆写。
- 敏感密钥（AI 供应商 API Key、Jina Web Search Key、腾讯云 COS SecretKey）使用 AES-256-GCM 加密落库，前端仅读取脱敏状态。
- OpenAPI / MCP Token 使用 SHA-256 哈希存储，仅在创建时展示一次明文。
- 二进制大文件（`data/books/`、`data/covers/`、`data/search-indexes/`、`data/knowledge-maps/`）保留在本地数据目录，由鉴权路由按 `ETag` 流式响应。

## v1 → v2 无缝迁移

首次启动时若检测到 `data/learning-center.db`（v1 数据库）且尚未执行迁移：
1. 自动调用 SQLite 在线备份 API 将 v1 库备份至 `data/backups/learning-center-v1-<timestamp>.db`。
2. 事务无损迁移书籍、书单、回收站、高亮/评论/术语、阅读轨迹、讨论、思维导图、对话历史、AI 模型配置（自动加密）、联网搜索、分享链接、COS 配置、OpenAPI Token 与资源库清单，同时复用原有 `books/`、`covers/`、`search-indexes/` 文件目录。
3. 写入 `SystemMeta` 幂等标记，不修改也不删除原始 v1 文件。也可手动运行 `pnpm db:migrate-v1`。

## 已下线功能

- 章节讲解视频（Remotion + Headless Chrome + ffmpeg + 阿里云 TTS）
- AI OAuth 登录（Codex / Kimi Coding）
- 旧版 `epubjs` 客户端解析与 `PUT/GET /api/state/:domain` 整包快照同步
