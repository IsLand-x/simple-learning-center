import { randomBytes, randomUUID } from "node:crypto";
import { join } from "node:path";
import { Readable } from "node:stream";
import { zValidator } from "@hono/zod-validator";
import {
  createBookResourceInputSchema,
  renameBookResourceInputSchema,
  searchIndexPayloadSchema,
  updateBookInputSchema,
  updateBookProgressInputSchema,
} from "@learning-center/shared";
import { Hono } from "hono";
import { prisma } from "../db.js";
import { statusError } from "../lib/errors.js";
import {
  bookPath,
  buildFileResponse,
  deleteBookArtifacts,
  exists,
  findBookCoverPath,
  knowledgeMapDirectoryPath,
} from "../lib/files.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";
import { BOOK_LIST_SELECT, importEpubFromStream, serializeBookRow } from "../services/epub.js";
import { readBookSearchIndex, saveBookSearchIndex, searchBookContent } from "../services/search.js";

const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

async function purgeExpiredTrash(ownerId: string) {
  const cutoff = Date.now() - TRASH_RETENTION_MS;
  const expired = await prisma.book.findMany({
    where: { ownerId, deletedAt: { not: null, lt: cutoff } },
    select: { id: true },
  });
  for (const item of expired) {
    await prisma.book.delete({ where: { id: item.id } });
    await deleteBookArtifacts(item.id);
  }
}

export const booksRoutes = new Hono<AppEnv>();

booksRoutes.use("*", requireAuth);

booksRoutes.get("/", async (c) => {
  const ownerId = c.get("ownerId");
  await purgeExpiredTrash(ownerId);
  const rows = await prisma.book.findMany({
    where: { ownerId, deletedAt: null },
    orderBy: [{ pinnedAt: "desc" }, { updatedAt: "desc" }],
    select: BOOK_LIST_SELECT,
  });
  return c.json({ books: rows.map(serializeBookRow) });
});

booksRoutes.get("/trash", async (c) => {
  const ownerId = c.get("ownerId");
  await purgeExpiredTrash(ownerId);
  const rows = await prisma.book.findMany({
    where: { ownerId, deletedAt: { not: null } },
    orderBy: { deletedAt: "desc" },
    select: BOOK_LIST_SELECT,
  });
  return c.json({ books: rows.map(serializeBookRow) });
});

booksRoutes.post("/demo", async (c) => {
  const ownerId = c.get("ownerId");
  const existing = await prisma.book.findFirst({
    where: { ownerId, kind: "demo", deletedAt: null },
  });
  if (existing) {
    return c.json({ book: serializeBookRow(existing) });
  }
  const now = Date.now();
  const created = await prisma.book.create({
    data: {
      id: `demo-${randomUUID().slice(0, 8)}`,
      ownerId,
      kind: "demo",
      title: "深入浅出学习方法（示范书）",
      author: "学习中心",
      fileName: "demo.epub",
      fileSize: 0,
      createdAt: now,
      updatedAt: now,
      progress: 0,
      currentChapter: "第一章：主动阅读与提问",
      currentPage: 1,
      totalPages: 3,
      tocJson: JSON.stringify([
        { id: "demo-ch-1", href: "#demo-ch-1", label: "第一章：主动阅读与提问" },
        { id: "demo-ch-2", href: "#demo-ch-2", label: "第二章：高亮、评论与概念卡片" },
        { id: "demo-ch-3", href: "#demo-ch-3", label: "第三章：与 AI 协作构建知识网络" },
      ]),
    },
  });
  return c.json({ book: serializeBookRow(created) }, 201);
});

// Upload EPUB via multipart/form-data ("file") or raw application/epub+zip
booksRoutes.post("/", async (c) => {
  const ownerId = c.get("ownerId");
  const contentType = c.req.header("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) {
      throw statusError(400, "请选择要导入的 EPUB 文件");
    }
    const fileName = file.name || "导入书籍.epub";
    if (!/\.epub$/i.test(fileName)) {
      throw statusError(400, "仅支持导入 .epub 格式书籍");
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const book = await importEpubFromStream(ownerId, Readable.from(buffer), fileName);
    return c.json({ book }, 201);
  }

  if (contentType.toLowerCase().startsWith("application/epub+zip")) {
    const fileName = c.req.query("filename") || "导入书籍.epub";
    if (!/\.epub$/i.test(fileName) || /[/\\]/.test(fileName)) {
      throw statusError(400, "文件名必须是有效的 .epub 文件名");
    }
    const webBody = c.req.raw.body;
    if (!webBody) throw statusError(400, "上传文件为空");
    const book = await importEpubFromStream(
      ownerId,
      Readable.fromWeb(webBody as import("node:stream/web").ReadableStream),
      fileName,
    );
    return c.json({ book }, 201);
  }

  throw statusError(415, "请使用 multipart/form-data 或 application/epub+zip 上传 EPUB 文件");
});

booksRoutes.get("/:id", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const row = await prisma.book.findFirst({ where: { id, ownerId } });
  if (!row) throw statusError(404, "书籍不存在");
  return c.json({ book: serializeBookRow(row) });
});

booksRoutes.patch("/:id", zValidator("json", updateBookInputSchema), async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const input = c.req.valid("json");

  const existing = await prisma.book.findFirst({ where: { id, ownerId, deletedAt: null } });
  if (!existing) throw statusError(404, "书籍不存在");

  const now = Date.now();
  const updated = await prisma.book.update({
    where: { id },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.author !== undefined ? { author: input.author } : {}),
      ...(input.pinned !== undefined ? { pinnedAt: input.pinned ? now : null } : {}),
      ...(input.archived !== undefined ? { archivedAt: input.archived ? now : null } : {}),
      ...(input.toc !== undefined ? { tocJson: JSON.stringify(input.toc) } : {}),
      updatedAt: now,
    },
  });
  return c.json({ book: serializeBookRow(updated) });
});

booksRoutes.patch("/:id/progress", zValidator("json", updateBookProgressInputSchema), async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const input = c.req.valid("json");

  const existing = await prisma.book.findFirst({ where: { id, ownerId, deletedAt: null } });
  if (!existing) throw statusError(404, "书籍不存在");

  const incomingTs = input.locationUpdatedAt ?? Date.now();
  if (existing.locationUpdatedAt != null && incomingTs < existing.locationUpdatedAt) {
    return c.json({ book: serializeBookRow(existing), ignored: true });
  }

  const updated = await prisma.book.update({
    where: { id },
    data: {
      progress: input.progress,
      ...(input.currentCfi !== undefined ? { currentCfi: input.currentCfi } : {}),
      ...(input.currentChapter !== undefined ? { currentChapter: input.currentChapter } : {}),
      ...(input.currentPage !== undefined ? { currentPage: input.currentPage } : {}),
      ...(input.totalPages !== undefined ? { totalPages: input.totalPages } : {}),
      locationUpdatedAt: incomingTs,
      updatedAt: Math.max(existing.updatedAt, incomingTs),
    },
  });
  return c.json({ book: serializeBookRow(updated) });
});

booksRoutes.post("/:id/trash", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const existing = await prisma.book.findFirst({
    where: { id, ownerId, deletedAt: null },
    include: { bookListItems: true },
  });
  if (!existing) throw statusError(404, "书籍不存在");

  const deletedAt = Date.now();
  const positions = existing.bookListItems.map((i) => ({
    bookListId: i.bookListId,
    index: i.position,
  }));

  const updated = await prisma.$transaction(async (tx) => {
    await tx.bookListItem.deleteMany({ where: { bookId: id } });
    return tx.book.update({
      where: { id },
      data: {
        deletedAt,
        trashedMetaJson: JSON.stringify(positions),
      },
    });
  });

  return c.json({ book: serializeBookRow(updated), deletedAt });
});

booksRoutes.post("/:id/restore", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const existing = await prisma.book.findFirst({
    where: { id, ownerId, deletedAt: { not: null } },
  });
  if (!existing) throw statusError(404, "回收站中找不到该书籍");

  let positions: Array<{ bookListId: string; index: number }> = [];
  try {
    const parsed = JSON.parse(existing.trashedMetaJson || "[]");
    if (Array.isArray(parsed)) positions = parsed;
  } catch {
    positions = [];
  }

  const restored = await prisma.$transaction(async (tx) => {
    const book = await tx.book.update({
      where: { id },
      data: { deletedAt: null, trashedMetaJson: null, updatedAt: Date.now() },
    });
    for (const pos of positions) {
      const list = await tx.bookList.findFirst({ where: { id: pos.bookListId, ownerId } });
      if (list) {
        await tx.bookListItem.upsert({
          where: { bookListId_bookId: { bookListId: pos.bookListId, bookId: id } },
          create: { bookListId: pos.bookListId, bookId: id, position: pos.index },
          update: { position: pos.index },
        });
      }
    }
    return book;
  });

  return c.json({ book: serializeBookRow(restored) });
});

booksRoutes.delete("/:id", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const existing = await prisma.book.findFirst({ where: { id, ownerId } });
  if (!existing) throw statusError(404, "书籍不存在");

  await prisma.book.delete({ where: { id } });
  await deleteBookArtifacts(id);
  return c.json({ deleted: true, id });
});

booksRoutes.on(["GET", "HEAD"], "/:id/file", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const existing = await prisma.book.findFirst({ where: { id, ownerId }, select: { id: true } });
  if (!existing) throw statusError(404, "书籍不存在");

  const response = await buildFileResponse(bookPath(id), c.req.method, {
    cacheControl: "private, no-cache",
    ifNoneMatch: c.req.header("if-none-match"),
  });
  if (!response) throw statusError(404, "书籍文件不存在");
  return response;
});

booksRoutes.on(["GET", "HEAD"], "/:id/cover", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const existing = await prisma.book.findFirst({ where: { id, ownerId }, select: { id: true } });
  if (!existing) throw statusError(404, "书籍不存在");

  const coverPath = await findBookCoverPath(id);
  if (!coverPath) throw statusError(404, "书籍封面不存在");
  const response = await buildFileResponse(coverPath, c.req.method, {
    cacheControl: "private, max-age=604800",
    ifNoneMatch: c.req.header("if-none-match"),
  });
  if (!response) throw statusError(404, "书籍封面不存在");
  response.headers.set("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
});

// Share management
booksRoutes.get("/:id/share", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const book = await prisma.book.findFirst({
    where: { id, ownerId, deletedAt: null },
    include: { share: true },
  });
  if (!book) throw statusError(404, "书籍不存在");
  return c.json({
    shared: Boolean(book.share),
    token: book.share?.token ?? null,
    createdAt: book.share?.createdAt ?? null,
  });
});

booksRoutes.post("/:id/share", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const book = await prisma.book.findFirst({
    where: { id, ownerId, deletedAt: null },
    include: { share: true },
  });
  if (!book) throw statusError(404, "书籍不存在");
  if (book.kind !== "epub") throw statusError(400, "仅支持分享 EPUB 书籍");

  if (book.share) {
    return c.json({ shared: true, token: book.share.token, createdAt: book.share.createdAt });
  }

  const token = randomBytes(18).toString("base64url");
  const createdAt = Date.now();
  await prisma.bookShare.create({
    data: { bookId: id, token, createdAt },
  });
  return c.json({ shared: true, token, createdAt }, 201);
});

booksRoutes.delete("/:id/share", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const book = await prisma.book.findFirst({ where: { id, ownerId }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");
  await prisma.bookShare.deleteMany({ where: { bookId: id } });
  return c.body(null, 204);
});

// Book resources (saved diagrams / knowledge maps)
booksRoutes.get("/:id/resources", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const book = await prisma.book.findFirst({ where: { id, ownerId, deletedAt: null }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");
  const rows = await prisma.bookResource.findMany({
    where: { bookId: id },
    orderBy: { savedAt: "desc" },
  });
  const encoded = encodeURIComponent(id);
  return c.json({
    resources: rows.map((r) => ({
      imageId: r.imageId,
      title: r.title,
      savedAt: r.savedAt,
      url: `/api/books/${encoded}/knowledge-maps/${r.imageId}`,
    })),
  });
});

booksRoutes.post("/:id/resources", zValidator("json", createBookResourceInputSchema), async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const { imageId, title } = c.req.valid("json");
  const book = await prisma.book.findFirst({ where: { id, ownerId, deletedAt: null }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");

  if (!(await exists(join(knowledgeMapDirectoryPath(id), `${imageId}.png`)))) {
    throw statusError(404, "这本书的图片不存在");
  }

  await prisma.bookResource.upsert({
    where: { bookId_imageId: { bookId: id, imageId } },
    create: { id: randomUUID(), bookId: id, imageId, title, savedAt: Date.now() },
    update: { title },
  });

  const rows = await prisma.bookResource.findMany({
    where: { bookId: id },
    orderBy: { savedAt: "desc" },
  });
  const encoded = encodeURIComponent(id);
  return c.json({
    resources: rows.map((r) => ({
      imageId: r.imageId,
      title: r.title,
      savedAt: r.savedAt,
      url: `/api/books/${encoded}/knowledge-maps/${r.imageId}`,
    })),
  });
});

booksRoutes.patch(
  "/:id/resources/:imageId",
  zValidator("json", renameBookResourceInputSchema),
  async (c) => {
    const ownerId = c.get("ownerId");
    const id = c.req.param("id");
    const imageId = c.req.param("imageId");
    const { title } = c.req.valid("json");
    const book = await prisma.book.findFirst({ where: { id, ownerId, deletedAt: null }, select: { id: true } });
    if (!book) throw statusError(404, "书籍不存在");

    const updated = await prisma.bookResource.updateMany({
      where: { bookId: id, imageId },
      data: { title },
    });
    if (!updated.count) throw statusError(404, "图片资源不存在");
    return c.json({ ok: true });
  },
);

booksRoutes.delete("/:id/resources/:imageId", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const imageId = c.req.param("imageId");
  const book = await prisma.book.findFirst({ where: { id, ownerId, deletedAt: null }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");
  await prisma.bookResource.deleteMany({ where: { bookId: id, imageId } });
  return c.json({ ok: true });
});

booksRoutes.on(["GET", "HEAD"], "/:id/knowledge-maps/:imageId", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const imageId = c.req.param("imageId");
  if (!/^[0-9a-f-]{36}$/i.test(imageId)) throw statusError(400, "图片标识不正确");
  const book = await prisma.book.findFirst({ where: { id, ownerId }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");

  const response = await buildFileResponse(
    join(knowledgeMapDirectoryPath(id), `${imageId}.png`),
    c.req.method,
    { cacheControl: "private, max-age=31536000, immutable", ifNoneMatch: c.req.header("if-none-match") },
  );
  if (!response) throw statusError(404, "图片不存在");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
});

booksRoutes.on(["GET", "HEAD"], "/:id/knowledge-maps/:imageId/script", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const imageId = c.req.param("imageId");
  if (!/^[0-9a-f-]{36}$/i.test(imageId)) throw statusError(400, "图片标识不正确");
  const book = await prisma.book.findFirst({ where: { id, ownerId }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");

  const response = await buildFileResponse(
    join(knowledgeMapDirectoryPath(id), `${imageId}.js`),
    c.req.method,
    { cacheControl: "private, max-age=31536000, immutable" },
  );
  if (!response) throw statusError(404, "脚本不存在");
  response.headers.set("Content-Disposition", 'attachment; filename="diagram.js"');
  response.headers.set("Content-Security-Policy", "sandbox; default-src 'none'");
  return response;
});

// Search index & in-book search
booksRoutes.get("/:id/search-index", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const book = await prisma.book.findFirst({ where: { id, ownerId }, select: { id: true, fileSize: true } });
  if (!book) throw statusError(404, "书籍不存在");
  const stored = await readBookSearchIndex(id);
  if (!stored) return c.json({ ready: false, passageCount: 0 });
  return c.json({
    ready: stored.fileSize === book.fileSize || book.fileSize === 0,
    version: stored.version,
    fileSize: stored.fileSize,
    passageCount: stored.passages.length,
  });
});

booksRoutes.put("/:id/search-index", zValidator("json", searchIndexPayloadSchema), async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const payload = c.req.valid("json");
  if (payload.bookId !== id) throw statusError(400, "索引书籍标识不匹配");
  const book = await prisma.book.findFirst({ where: { id, ownerId }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");
  await saveBookSearchIndex(payload);
  return c.body(null, 204);
});

booksRoutes.get("/:id/search", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const q = c.req.query("q") ?? "";
  const limit = Number(c.req.query("limit") ?? 10);
  const book = await prisma.book.findFirst({ where: { id, ownerId } });
  if (!book) throw statusError(404, "书籍不存在");
  const result = await searchBookContent(
    { id: book.id, title: book.title, fileSize: book.fileSize },
    q,
    Number.isFinite(limit) ? limit : 10,
  );
  return c.json(result);
});
