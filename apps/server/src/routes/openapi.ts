import { Readable } from "node:stream";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import { statusError } from "../lib/errors.js";
import { createRequireAuthOrMcpToken, requireAuthOrMcpToken, type AppEnv } from "../middleware/auth.js";
import { importEpubFromStream } from "../services/epub.js";
import { createLibraryMcpServer } from "../services/mcp.js";

export const openApiRoutes = new Hono<AppEnv>();

openApiRoutes.post("/v1/books", requireAuthOrMcpToken, async (c) => {
  const ownerId = c.get("ownerId");
  const contentType = c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/epub+zip") {
    throw statusError(415, "请使用 application/epub+zip 上传 EPUB 文件");
  }
  const fileName = c.req.query("filename") || "导入书籍.epub";
  if (
    fileName.length > 255 ||
    /[/\\]/.test(fileName) ||
    Array.from(fileName).some((ch) => ch.charCodeAt(0) < 32) ||
    !/\.epub$/i.test(fileName)
  ) {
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
});

const requireMcp = createRequireAuthOrMcpToken({ jsonRpcError: true });

openApiRoutes.all("/mcp", requireMcp, async (c) => {
  const ownerId = c.get("ownerId");
  const mcpServer = createLibraryMcpServer(ownerId);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await mcpServer.connect(transport);
  try {
    return await transport.handleRequest(c.req.raw);
  } finally {
    await transport.close().catch(() => undefined);
    await mcpServer.close().catch(() => undefined);
  }
});
