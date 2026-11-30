# Simple Learning Center（v2）

一个面向个人自部署的 **EPUB 深度阅读与 AI 学习工作台**，采用与 `simple-notion` 完全对齐的 **pnpm Monorepo 前后端分离架构**、**React 19 + Tailwind v4 + shadcn/ui**、**TanStack Query + Zustand**、**Hono + Prisma SQLite + Better Auth**。

## 核心能力

- **单用户强鉴权**：基于 Better Auth + `HttpOnly` Cookie Session，关闭公开注册，通过环境变量（`OWNER_EMAIL` / `OWNER_PASSWORD`）引导唯一管理员账号。
- **书架与书单**：服务端 `yauzl` 解析 EPUB 元数据/目录/封面、示范书、书单管理、置顶/归档、回收站（30 天保留可恢复）、公开分享页（含豆瓣简介/评分/书评）。
- **EPUB 阅读器**：Foliate.js 引擎（独立封装在 `packages/foliate-engine`）、21 套独立阅读纸张主题与排版设置、精确 CFI 阅读进度同步、划词高亮/评论/术语表、全书分段搜索索引与阅读轨迹统计。
- **AI 学习助手**：服务端 PiAgent 多步工具调用（全书搜索、段落读取、当前章节、高亮与阅读轨迹、Jina 联网搜索、QuickJS + Resvg 脚本绘图、自动归纳讨论卡片），后台运行并通过 SSE 实时推流，API Key 服务端 AES-256-GCM 加密存储。
- **章节思维导图**：基于 React Flow + Dagre 提炼带原文逐字出处的章节观点导图。
- **OpenAPI / MCP**：支持 Bearer Token 接入 MCP Server 与批量 EPUB 导入。
- **v1 → v2 无缝迁移**：首次启动自动检测并备份旧版 `data/learning-center.db` 及 JSON 配置文件，幂等无损迁移至 Prisma SQLite 数据库。

## 快速开始

```bash
# 1. 安装依赖
pnpm install

# 2. 配置环境变量
cp .env.example .env

# 3. 生成 Prisma Client 并初始化数据库
pnpm db:generate
pnpm db:push

# 4. 启动前后端开发服务器
pnpm dev
```

- 前端开发服务：`http://localhost:5173`（自动代理 `/api` 到后端）
- 后端服务：`http://localhost:3001`

## 常用命令

```bash
pnpm dev           # 同时启动前后端开发服务
pnpm build         # 全量构建 shared / foliate-engine / server / web
pnpm typecheck     # 全量 TypeScript 严格类型检查
pnpm test          # 运行共享 Schema 与 v1→v2 迁移测试
pnpm db:generate   # 生成 Prisma Client
pnpm db:push       # 同步 Prisma Schema 至 SQLite
pnpm db:migrate-v1 # 手动执行 v1 → v2 数据迁移
```

## Docker 部署

```bash
cp .env.example .env
docker compose up -d --build
```
