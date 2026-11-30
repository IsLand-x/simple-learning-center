import { Hono } from "hono";
import { prisma } from "../db.js";
import { statusError } from "../lib/errors.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";

export const conversationsRoutes = new Hono<AppEnv>();

conversationsRoutes.use("*", requireAuth);

conversationsRoutes.get("/", async (c) => {
  const ownerId = c.get("ownerId");
  const bookId = c.req.query("bookId")?.trim();
  const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? 40)));
  const cursor = c.req.query("cursor")?.trim();

  if (bookId) {
    const book = await prisma.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
    if (!book) throw statusError(404, "书籍不存在");
  }

  const sessions = await prisma.chatSession.findMany({
    where: {
      book: { ownerId },
      ...(bookId ? { bookId } : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      messages: {
        select: { id: true, role: true, readAt: true },
      },
    },
  });

  const hasMore = sessions.length > limit;
  const page = hasMore ? sessions.slice(0, limit) : sessions;
  const nextCursor = hasMore ? (page.at(-1)?.id ?? null) : null;

  return c.json({
    sessions: page.map((s) => ({
      id: s.id,
      bookId: s.bookId,
      title: s.title,
      providerId: s.providerId,
      model: s.model,
      reasoningEffort: s.reasoningEffort,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      messageCount: s.messages.length,
      unreadCount: s.messages.filter((m) => m.role === "assistant" && !m.readAt).length,
    })),
    nextCursor,
  });
});

conversationsRoutes.get("/:id/messages", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const session = await prisma.chatSession.findFirst({
    where: { id, book: { ownerId } },
  });
  if (!session) throw statusError(404, "对话不存在");

  const messages = await prisma.chatMessage.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: "asc" },
  });

  return c.json({
    session: {
      id: session.id,
      bookId: session.bookId,
      title: session.title,
      providerId: session.providerId,
      model: session.model,
      reasoningEffort: session.reasoningEffort,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    },
    messages: messages.map((m) => ({
      id: m.id,
      bookId: m.bookId,
      conversationId: m.conversationId,
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
      dialogueContent: m.dialogueContentJson ? JSON.parse(m.dialogueContentJson) : undefined,
      readAt: m.readAt,
      quote: m.quoteJson ? JSON.parse(m.quoteJson) : null,
      createdAt: m.createdAt,
    })),
    nextCursor: null,
  });
});

conversationsRoutes.post("/:id/read", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const session = await prisma.chatSession.findFirst({
    where: { id, book: { ownerId } },
    select: { id: true },
  });
  if (!session) throw statusError(404, "对话不存在");

  await prisma.chatMessage.updateMany({
    where: { conversationId: id, role: "assistant", readAt: null },
    data: { readAt: Date.now() },
  });
  return c.json({ ok: true });
});

conversationsRoutes.delete("/:id", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const session = await prisma.chatSession.findFirst({
    where: { id, book: { ownerId } },
    select: { id: true },
  });
  if (!session) throw statusError(404, "对话不存在");

  await prisma.chatSession.delete({ where: { id } });
  return c.json({ deleted: true, id });
});
