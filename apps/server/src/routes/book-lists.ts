import { randomUUID } from "node:crypto";
import { zValidator } from "@hono/zod-validator";
import { createBookListInputSchema, updateBookListInputSchema } from "@learning-center/shared";
import { Hono } from "hono";
import { prisma } from "../db.js";
import { statusError } from "../lib/errors.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";

export const bookListsRoutes = new Hono<AppEnv>();

bookListsRoutes.use("*", requireAuth);

bookListsRoutes.get("/", async (c) => {
  const ownerId = c.get("ownerId");
  const rows = await prisma.bookList.findMany({
    where: { ownerId },
    include: { items: { orderBy: { position: "asc" } } },
    orderBy: { updatedAt: "desc" },
  });
  return c.json({
    bookLists: rows.map((row) => ({
      id: row.id,
      name: row.name,
      note: row.note,
      bookIds: row.items.map((i) => i.bookId),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
  });
});

bookListsRoutes.post("/", zValidator("json", createBookListInputSchema), async (c) => {
  const ownerId = c.get("ownerId");
  const input = c.req.valid("json");
  const id = randomUUID();
  const now = Date.now();
  const uniqueBookIds = [...new Set(input.bookIds)];

  await prisma.$transaction(async (tx) => {
    await tx.bookList.create({
      data: {
        id,
        ownerId,
        name: input.name,
        note: input.note,
        createdAt: now,
        updatedAt: now,
      },
    });
    for (let i = 0; i < uniqueBookIds.length; i += 1) {
      const bookId = uniqueBookIds[i]!;
      const exists = await tx.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
      if (exists) {
        await tx.bookListItem.create({
          data: { bookListId: id, bookId, position: i },
        });
      }
    }
  });

  return c.json(
    {
      bookList: {
        id,
        name: input.name,
        note: input.note,
        bookIds: uniqueBookIds,
        createdAt: now,
        updatedAt: now,
      },
    },
    201,
  );
});

bookListsRoutes.patch("/:id", zValidator("json", updateBookListInputSchema), async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const input = c.req.valid("json");

  const existing = await prisma.bookList.findFirst({ where: { id, ownerId } });
  if (!existing) throw statusError(404, "书单不存在");

  const now = Date.now();
  await prisma.$transaction(async (tx) => {
    await tx.bookList.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
        updatedAt: now,
      },
    });
    if (input.bookIds !== undefined) {
      await tx.bookListItem.deleteMany({ where: { bookListId: id } });
      const unique = [...new Set(input.bookIds)];
      for (let i = 0; i < unique.length; i += 1) {
        const bookId = unique[i]!;
        const exists = await tx.book.findFirst({ where: { id: bookId, ownerId }, select: { id: true } });
        if (exists) {
          await tx.bookListItem.create({ data: { bookListId: id, bookId, position: i } });
        }
      }
    }
  });

  const updated = await prisma.bookList.findUniqueOrThrow({
    where: { id },
    include: { items: { orderBy: { position: "asc" } } },
  });
  return c.json({
    bookList: {
      id: updated.id,
      name: updated.name,
      note: updated.note,
      bookIds: updated.items.map((i) => i.bookId),
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    },
  });
});

bookListsRoutes.delete("/:id", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  const existing = await prisma.bookList.findFirst({ where: { id, ownerId } });
  if (!existing) throw statusError(404, "书单不存在");
  await prisma.bookList.delete({ where: { id } });
  return c.json({ deleted: true, id });
});
