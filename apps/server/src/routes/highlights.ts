import { randomUUID } from "node:crypto";
import { zValidator } from "@hono/zod-validator";
import { createHighlightInputSchema, updateHighlightInputSchema } from "@learning-center/shared";
import { Hono } from "hono";
import { prisma } from "../db.js";
import { statusError } from "../lib/errors.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";

export const highlightsRoutes = new Hono<AppEnv>();

highlightsRoutes.use("*", requireAuth);

highlightsRoutes.get("/:bookId/highlights", async (c) => {
  const ownerId = c.get("ownerId");
  const bookId = c.req.param("bookId");
  const book = await prisma.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");

  const rows = await prisma.highlight.findMany({
    where: { bookId },
    orderBy: { createdAt: "desc" },
  });
  return c.json({ highlights: rows });
});

highlightsRoutes.post(
  "/:bookId/highlights",
  zValidator("json", createHighlightInputSchema),
  async (c) => {
    const ownerId = c.get("ownerId");
    const bookId = c.req.param("bookId");
    const input = c.req.valid("json");
    const book = await prisma.book.findFirst({
      where: { id: bookId, ownerId, deletedAt: null },
      select: { id: true },
    });
    if (!book) throw statusError(404, "书籍不存在");

    const now = Date.now();
    const created = await prisma.highlight.create({
      data: {
        id: input.id || randomUUID(),
        bookId,
        kind: input.kind ?? "highlight",
        text: input.text,
        cfi: input.cfi,
        chapter: input.chapter,
        page: input.page ?? null,
        comment: input.comment ?? null,
        commentUpdatedAt: input.comment ? now : null,
        definition: input.definition ?? null,
        createdAt: now,
        updatedAt: now,
      },
    });
    return c.json({ highlight: created }, 201);
  },
);

highlightsRoutes.patch(
  "/:bookId/highlights/:highlightId",
  zValidator("json", updateHighlightInputSchema),
  async (c) => {
    const ownerId = c.get("ownerId");
    const bookId = c.req.param("bookId");
    const highlightId = c.req.param("highlightId");
    const input = c.req.valid("json");

    const book = await prisma.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
    if (!book) throw statusError(404, "书籍不存在");

    const existing = await prisma.highlight.findFirst({ where: { id: highlightId, bookId } });
    if (!existing) throw statusError(404, "高亮不存在");

    const now = Date.now();
    const updated = await prisma.highlight.update({
      where: { id: highlightId },
      data: {
        ...(input.kind !== undefined ? { kind: input.kind } : {}),
        ...(input.text !== undefined ? { text: input.text } : {}),
        ...(input.chapter !== undefined ? { chapter: input.chapter } : {}),
        ...(input.page !== undefined ? { page: input.page } : {}),
        ...(input.definition !== undefined ? { definition: input.definition } : {}),
        ...(input.comment !== undefined
          ? { comment: input.comment, commentUpdatedAt: now }
          : {}),
        updatedAt: now,
      },
    });
    return c.json({ highlight: updated });
  },
);

highlightsRoutes.delete("/:bookId/highlights/:highlightId", async (c) => {
  const ownerId = c.get("ownerId");
  const bookId = c.req.param("bookId");
  const highlightId = c.req.param("highlightId");
  const book = await prisma.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
  if (!book) throw statusError(404, "书籍不存在");

  await prisma.highlight.deleteMany({ where: { id: highlightId, bookId } });
  return c.json({ deleted: true, id: highlightId });
});
