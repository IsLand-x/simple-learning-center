import { Hono } from "hono";
import { prisma } from "../db.js";
import { statusError } from "../lib/errors.js";
import { bookPath, buildFileResponse, findBookCoverPath } from "../lib/files.js";
import { doubanBooks } from "../services/douban.js";

export const publicShareRoutes = new Hono();

publicShareRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Content-Type-Options", "nosniff");
  await next();
});

async function resolveShareBook(token: string) {
  const share = await prisma.bookShare.findUnique({
    where: { token },
    include: { book: true },
  });
  if (!share || !share.book || share.book.deletedAt != null) {
    throw statusError(404, "分享链接无效或已取消");
  }
  return share.book;
}

publicShareRoutes.get("/:token", async (c) => {
  const book = await resolveShareBook(c.req.param("token"));
  return c.json({ title: book.title, author: book.author });
});

publicShareRoutes.get("/:token/douban", async (c) => {
  const book = await resolveShareBook(c.req.param("token"));
  return c.json(await doubanBooks.lookup(book.title, book.author));
});

publicShareRoutes.on(["GET", "HEAD"], "/:token/epub", async (c) => {
  const book = await resolveShareBook(c.req.param("token"));
  const response = await buildFileResponse(bookPath(book.id), c.req.method, {
    cacheControl: "private, no-store",
  });
  if (!response) throw statusError(404, "书籍文件不存在");
  response.headers.set("Content-Type", "application/epub+zip");
  response.headers.set(
    "Content-Disposition",
    `attachment; filename="book.epub"; filename*=UTF-8''${encodeURIComponent(`${book.title}.epub`)}`,
  );
  return response;
});

publicShareRoutes.on(["GET", "HEAD"], "/:token/cover", async (c) => {
  const book = await resolveShareBook(c.req.param("token"));
  const coverPath = await findBookCoverPath(book.id);
  if (!coverPath) throw statusError(404, "封面不存在");
  const response = await buildFileResponse(coverPath, c.req.method, {
    cacheControl: "private, no-store",
  });
  if (!response) throw statusError(404, "封面不存在");
  response.headers.set(
    "Content-Security-Policy",
    "sandbox; default-src 'none'; style-src 'unsafe-inline'",
  );
  return response;
});
