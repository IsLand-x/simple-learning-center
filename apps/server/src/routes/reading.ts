import { randomUUID } from "node:crypto";
import { zValidator } from "@hono/zod-validator";
import {
  createDiscussionInputSchema,
  createReadingSessionInputSchema,
  updateDiscussionInputSchema,
} from "@learning-center/shared";
import { Hono } from "hono";
import { prisma } from "../db.js";
import { statusError } from "../lib/errors.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";
import { serializeMindMapRow } from "../services/mindmaps.js";

export const readingRoutes = new Hono<AppEnv>();

readingRoutes.use("*", requireAuth);

// Reading sessions
readingRoutes.get("/:bookId/reading-sessions", async (c) => {
  const ownerId = c.get("ownerId");
  const bookId = c.req.param("bookId");
  const book = await prisma.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");

  const rows = await prisma.readingSession.findMany({
    where: { bookId },
    orderBy: { startedAt: "desc" },
    take: 200,
  });
  return c.json({ sessions: rows });
});

readingRoutes.post(
  "/:bookId/reading-sessions",
  zValidator("json", createReadingSessionInputSchema),
  async (c) => {
    const ownerId = c.get("ownerId");
    const bookId = c.req.param("bookId");
    const input = c.req.valid("json");
    const book = await prisma.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
    if (!book) throw statusError(404, "书籍不存在");

    const id = input.id || randomUUID();
    const session = await prisma.readingSession.upsert({
      where: { id },
      create: {
        id,
        bookId,
        startedAt: input.startedAt,
        endedAt: input.endedAt,
        durationMs: input.durationMs,
      },
      update: {
        endedAt: input.endedAt,
        durationMs: input.durationMs,
      },
    });
    return c.json({ session }, 201);
  },
);

// Discussions
function serializeDiscussion(row: {
  id: string;
  bookId: string;
  question: string;
  content: string;
  sourceJson: string;
  conversationId: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}) {
  let source = { passageId: "", chapter: "", href: "", quote: "" };
  try {
    source = { ...source, ...JSON.parse(row.sourceJson || "{}") };
  } catch {
    // ignore
  }
  return {
    id: row.id,
    bookId: row.bookId,
    question: row.question,
    content: row.content,
    source,
    conversationId: row.conversationId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

readingRoutes.get("/:bookId/discussions", async (c) => {
  const ownerId = c.get("ownerId");
  const bookId = c.req.param("bookId");
  const book = await prisma.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");

  const rows = await prisma.discussion.findMany({
    where: { bookId, deletedAt: null },
    orderBy: { createdAt: "desc" },
  });
  return c.json({ discussions: rows.map(serializeDiscussion) });
});

readingRoutes.post(
  "/:bookId/discussions",
  zValidator("json", createDiscussionInputSchema),
  async (c) => {
    const ownerId = c.get("ownerId");
    const bookId = c.req.param("bookId");
    const input = c.req.valid("json");
    const book = await prisma.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
    if (!book) throw statusError(404, "书籍不存在");

    const now = Date.now();
    const created = await prisma.discussion.create({
      data: {
        id: randomUUID(),
        bookId,
        question: input.question,
        content: input.content,
        sourceJson: JSON.stringify(
          input.source ?? { passageId: "", chapter: "", href: "", quote: "" },
        ),
        conversationId: input.conversationId ?? null,
        createdAt: now,
        updatedAt: now,
      },
    });
    return c.json({ discussion: serializeDiscussion(created) }, 201);
  },
);

readingRoutes.patch(
  "/:bookId/discussions/:discussionId",
  zValidator("json", updateDiscussionInputSchema),
  async (c) => {
    const ownerId = c.get("ownerId");
    const bookId = c.req.param("bookId");
    const discussionId = c.req.param("discussionId");
    const input = c.req.valid("json");
    const book = await prisma.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
    if (!book) throw statusError(404, "书籍不存在");

    const existing = await prisma.discussion.findFirst({
      where: { id: discussionId, bookId, deletedAt: null },
    });
    if (!existing) throw statusError(404, "讨论记录不存在");

    const updated = await prisma.discussion.update({
      where: { id: discussionId },
      data: {
        ...(input.question !== undefined ? { question: input.question } : {}),
        ...(input.content !== undefined ? { content: input.content } : {}),
        updatedAt: Date.now(),
      },
    });
    return c.json({ discussion: serializeDiscussion(updated) });
  },
);

readingRoutes.delete("/:bookId/discussions/:discussionId", async (c) => {
  const ownerId = c.get("ownerId");
  const bookId = c.req.param("bookId");
  const discussionId = c.req.param("discussionId");
  const book = await prisma.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");

  // Soft delete preserves idempotency when AI re-summarizes the same conversation message
  await prisma.discussion.updateMany({
    where: { id: discussionId, bookId },
    data: { deletedAt: Date.now() },
  });
  return c.json({ deleted: true, id: discussionId });
});

// Chapter Mind Maps
readingRoutes.get("/:bookId/mindmaps", async (c) => {
  const ownerId = c.get("ownerId");
  const bookId = c.req.param("bookId");
  const book = await prisma.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");

  const rows = await prisma.chapterMindMap.findMany({
    where: { bookId },
    orderBy: { updatedAt: "desc" },
  });
  return c.json({ mindMaps: rows.map(serializeMindMapRow) });
});

readingRoutes.delete("/:bookId/mindmaps/:mindMapId", async (c) => {
  const ownerId = c.get("ownerId");
  const bookId = c.req.param("bookId");
  const mindMapId = c.req.param("mindMapId");
  const book = await prisma.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");
  await prisma.chapterMindMap.deleteMany({ where: { id: mindMapId, bookId } });
  return c.json({ deleted: true, id: mindMapId });
});
