import { Readable } from "node:stream";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { prisma } from "../db.js";
import { statusError } from "../lib/errors.js";
import { importEpubFromStream, serializeBookRow } from "./epub.js";

const idSchema = z.string().trim().min(1).max(200);
const pagination = {
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(100).default(50),
};

function paginate<T>(items: T[], { offset, limit }: { offset: number; limit: number }) {
  return {
    items: items.slice(offset, offset + limit),
    total: items.length,
    nextOffset: offset + limit < items.length ? offset + limit : null,
  };
}

export function createLibraryMcpServer(ownerId: string) {
  const server = new McpServer({ name: "learning-center", version: "2.0.0" });

  function tool<T extends z.ZodRawShape>(
    name: string,
    description: string,
    shape: T,
    readOnly: boolean,
    action: (args: z.output<z.ZodObject<T>>) => Promise<Record<string, unknown>>,
    destructive = false,
  ) {
    const inputSchema = z.object(shape).strict();
    server.registerTool(
      name,
      {
        description,
        inputSchema,
        annotations: { readOnlyHint: readOnly, destructiveHint: destructive, openWorldHint: false },
      },
      async (args) => {
        try {
          const result = await action(args as z.output<z.ZodObject<T>>);
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        } catch (error) {
          const details = error as { status?: number; message?: string };
          return {
            isError: true,
            content: [
              {
                type: "text",
                text:
                  details.status && details.status < 500 && details.message
                    ? details.message
                    : "操作失败，请稍后重试",
              },
            ],
          };
        }
      },
    );
  }

  tool(
    "list_book",
    "列出书架中的书籍，包含名称、作者、阅读进度（0–100）及所属书单；不包含回收站。",
    pagination,
    true,
    async (args) => {
      const books = await prisma.book.findMany({
        where: { ownerId, deletedAt: null },
        include: { bookListItems: true },
        orderBy: { updatedAt: "desc" },
      });
      const items = books.map((b) => ({
        id: b.id,
        title: b.title,
        author: b.author,
        progress: Math.round(b.progress),
        currentChapter: b.currentChapter,
        bookListIds: b.bookListItems.map((i) => i.bookListId),
        updatedAt: b.updatedAt,
      }));
      return paginate(items, args);
    },
  );

  tool(
    "edit_book",
    "仅编辑书籍所属书单：book_list_ids 为完整的目标书单 ID 列表，空数组表示移出所有书单。",
    { book_id: idSchema, book_list_ids: z.array(idSchema).max(500) },
    false,
    async ({ book_id, book_list_ids }) => {
      const book = await prisma.book.findFirst({ where: { id: book_id, ownerId, deletedAt: null } });
      if (!book) throw statusError(404, "书籍不存在");
      const uniqueIds = [...new Set(book_list_ids)];
      const lists = await prisma.bookList.findMany({
        where: { ownerId, id: { in: uniqueIds } },
      });
      if (lists.length !== uniqueIds.length) throw statusError(400, "包含不存在的书单 ID");

      await prisma.$transaction(async (tx) => {
        await tx.bookListItem.deleteMany({ where: { bookId: book_id } });
        for (const listId of uniqueIds) {
          const maxPos = await tx.bookListItem.count({ where: { bookListId: listId } });
          await tx.bookListItem.create({
            data: { bookListId: listId, bookId: book_id, position: maxPos },
          });
        }
      });

      return { bookId: book_id, bookListIds: uniqueIds };
    },
    true,
  );

  tool(
    "list_book_highlight_and_comment",
    "列出指定书籍的高亮与评论，包括原文、位置和评论正文。",
    { book_id: idSchema, ...pagination },
    true,
    async (args) => {
      const book = await prisma.book.findFirst({
        where: { id: args.book_id, ownerId, deletedAt: null },
      });
      if (!book) throw statusError(404, "书籍不存在");
      const rows = await prisma.highlight.findMany({
        where: { bookId: args.book_id },
        orderBy: { createdAt: "desc" },
      });
      return paginate(rows, args);
    },
  );

  tool(
    "trash_book",
    "将书籍放入回收站，保留书籍文件、高亮和评论；可在应用内恢复。",
    { book_id: idSchema },
    false,
    async ({ book_id }) => {
      const book = await prisma.book.findFirst({ where: { id: book_id, ownerId, deletedAt: null } });
      if (!book) throw statusError(404, "书籍不存在");
      const deletedAt = Date.now();
      await prisma.book.update({ where: { id: book_id }, data: { deletedAt } });
      return { bookId: book_id, deletedAt };
    },
    true,
  );

  tool(
    "list_book_list",
    "列出书单，包含 ID、名称、说明、书籍 ID 和更新时间。",
    pagination,
    true,
    async (args) => {
      const lists = await prisma.bookList.findMany({
        where: { ownerId },
        include: { items: { orderBy: { position: "asc" } } },
        orderBy: { updatedAt: "desc" },
      });
      const items = lists.map((l) => ({
        id: l.id,
        name: l.name,
        note: l.note,
        bookIds: l.items.map((i) => i.bookId),
        createdAt: l.createdAt,
        updatedAt: l.updatedAt,
      }));
      return paginate(items, args);
    },
  );

  tool(
    "edit_book_list",
    "编辑已有书单的名称、说明或完整的书籍 ID 列表。",
    {
      book_list_id: idSchema,
      expected_updated_at: z.number().int().min(0),
      name: z.string().trim().min(1).max(100).optional(),
      note: z.string().max(2000).optional(),
      book_ids: z.array(idSchema).max(10000).optional(),
    },
    false,
    async ({ book_list_id, expected_updated_at, name, note, book_ids }) => {
      const list = await prisma.bookList.findFirst({ where: { id: book_list_id, ownerId } });
      if (!list) throw statusError(404, "书单不存在");
      if (Math.trunc(list.updatedAt) !== expected_updated_at) {
        throw statusError(409, "书单已被其他操作更新，请重新获取后再编辑");
      }
      const now = Date.now();
      await prisma.$transaction(async (tx) => {
        await tx.bookList.update({
          where: { id: book_list_id },
          data: {
            ...(name !== undefined ? { name } : {}),
            ...(note !== undefined ? { note } : {}),
            updatedAt: now,
          },
        });
        if (book_ids !== undefined) {
          await tx.bookListItem.deleteMany({ where: { bookListId: book_list_id } });
          const unique = [...new Set(book_ids)];
          for (let idx = 0; idx < unique.length; idx += 1) {
            await tx.bookListItem.create({
              data: { bookListId: book_list_id, bookId: unique[idx]!, position: idx },
            });
          }
        }
      });
      return { id: book_list_id, updatedAt: now };
    },
    true,
  );

  tool(
    "upload_book",
    "导入 EPUB。将文件二进制编码为 Base64 后传入 epub_base64（最多 10 MiB）。较大文件请调用 POST /api/openapi/v1/books。",
    {
      file_name: z
        .string()
        .min(1)
        .max(255)
        .refine(
          (v) => /\.epub$/i.test(v) && !/[/\\]/.test(v),
          "必须是有效的 EPUB 文件名",
        ),
      epub_base64: z
        .string()
        .min(4)
        .max(13981016)
        .regex(/^[A-Za-z0-9+/]*={0,2}$/),
    },
    false,
    async ({ file_name, epub_base64 }) => {
      const bytes = Buffer.from(epub_base64, "base64");
      if (bytes.length > 10 * 1024 * 1024) {
        throw statusError(413, "文件超过 10 MiB，请使用 HTTP 上传接口");
      }
      const book = await importEpubFromStream(ownerId, Readable.from(bytes), file_name);
      return { book };
    },
  );

  return server;
}
