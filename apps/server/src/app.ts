import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import { auth } from "./auth.js";
import { env } from "./env.js";
import { HttpError } from "./lib/errors.js";
import { requireAuth, type AppEnv } from "./middleware/auth.js";
import { isAllowedOrigin } from "./origins.js";
import { aiRoutes } from "./routes/ai.js";
import { bookListsRoutes } from "./routes/book-lists.js";
import { booksRoutes } from "./routes/books.js";
import { conversationsRoutes } from "./routes/conversations.js";
import { highlightsRoutes } from "./routes/highlights.js";
import { oauthRoutes, wellKnownRoutes } from "./routes/oauth.js";
import { openApiRoutes } from "./routes/openapi.js";
import { readingRoutes } from "./routes/reading.js";
import { settingsRoutes } from "./routes/settings.js";
import { publicShareRoutes } from "./routes/shares.js";
import { systemRoutes } from "./routes/system.js";

export const app = new Hono<AppEnv>();

app.use("*", logger());
app.use("*", secureHeaders());

// Public CORS for OAuth discovery & token/DCR/revocation endpoints
app.use(
  "/.well-known/*",
  cors({
    origin: "*",
    allowMethods: ["GET", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "MCP-Protocol-Version"],
  }),
);

const publicOAuthCors = cors({
  origin: "*",
  allowMethods: ["POST", "OPTIONS"],
  allowHeaders: ["Content-Type", "Authorization"],
});
app.use("/api/oauth/register", publicOAuthCors);
app.use("/api/oauth/token", publicOAuthCors);
app.use("/api/oauth/revoke", publicOAuthCors);

// Hybrid CORS for MCP endpoint: trusted origins get credentials, external origins get wildcard *
app.use("/api/openapi/mcp", async (c, next) => {
  const origin = c.req.header("origin");
  if (origin && isAllowedOrigin(origin)) {
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Access-Control-Allow-Credentials", "true");
    c.header("Vary", "Origin");
  } else {
    c.header("Access-Control-Allow-Origin", "*");
  }
  c.header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  c.header(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, x-api-key, Mcp-Session-Id, MCP-Protocol-Version",
  );
  c.header("Access-Control-Expose-Headers", "WWW-Authenticate, Mcp-Session-Id");
  if (c.req.method === "OPTIONS") {
    return c.body(null, 204);
  }
  await next();
});

const defaultApiCors = cors({
  origin: (origin) => (origin && isAllowedOrigin(origin) ? origin : null),
  allowHeaders: ["Content-Type", "Authorization", "x-api-key", "Mcp-Session-Id"],
  exposeHeaders: ["Mcp-Session-Id"],
  allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  credentials: true,
});

const CUSTOM_CORS_PATHS = new Set([
  "/api/openapi/mcp",
  "/api/oauth/register",
  "/api/oauth/token",
  "/api/oauth/revoke",
]);

app.use("/api/*", async (c, next) => {
  if (CUSTOM_CORS_PATHS.has(c.req.path)) {
    await next();
    return;
  }
  return defaultApiCors(c, next);
});

// OAuth 2.1 discovery metadata (RFC 9728 / RFC 8414 / OIDC fallback)
app.route("/.well-known", wellKnownRoutes);

// Health endpoint for Docker / reverse proxy liveness probes
app.get("/api/health", (c) => c.json({ status: "ok" }));

// Public book share routes (token-gated, no user session required)
app.route("/api/public/book-shares", publicShareRoutes);

// Defense-in-depth: explicitly block any public sign-up attempts
const rejectSignUp = (c: Context) =>
  c.json({ error: "此自托管实例已关闭公开注册" }, 403);
app.all("/api/auth/sign-up", rejectSignUp);
app.all("/api/auth/sign-up/*", rejectSignUp);

// Better Auth routes (sign-in, sign-out, get-session, change-password)
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

// OAuth 2.1 authorization, DCR, token & revocation endpoints
app.route("/api/oauth", oauthRoutes);

// OpenAPI & MCP routes (Bearer token or session)
app.route("/api/openapi", openApiRoutes);

// Authenticated domain routes
app.route("/api/books", booksRoutes);
app.route("/api/books", highlightsRoutes);
app.route("/api/books", readingRoutes);
app.route("/api/book-lists", bookListsRoutes);
app.route("/api/conversations", conversationsRoutes);
app.route("/api/ai", aiRoutes);
app.route("/api/settings", settingsRoutes);
app.route("/api/system", systemRoutes);

// Catch-all for unknown /api/* routes (still enforce auth)
app.all("/api/*", requireAuth, (c) => c.json({ error: "接口不存在" }, 404));

// Single-container production mode: serve built SPA static assets when WEB_DIST_DIR is configured
if (env.WEB_DIST_DIR && existsSync(env.WEB_DIST_DIR)) {
  const staticRoot = path.relative(process.cwd(), env.WEB_DIST_DIR) || ".";
  const indexHtmlPath = path.join(env.WEB_DIST_DIR, "index.html");
  const indexHtml = existsSync(indexHtmlPath) ? readFileSync(indexHtmlPath, "utf-8") : null;

  app.use("/assets/*", async (c, next) => {
    await next();
    if (c.res.status === 200) {
      c.header("Cache-Control", "public, max-age=31536000, immutable");
    }
  });

  app.use("/sw.js", async (c, next) => {
    await next();
    if (c.res.status === 200) {
      c.header("Cache-Control", "no-cache");
    }
  });

  app.use("/manifest.webmanifest", async (c, next) => {
    await next();
    if (c.res.status === 200) {
      c.header("Content-Type", "application/manifest+json; charset=utf-8");
      c.header("Cache-Control", "no-cache");
    }
  });

  app.use("*", serveStatic({ root: staticRoot }));

  if (indexHtml) {
    app.get("*", (c) => {
      const pathname = new URL(c.req.url).pathname;
      if (pathname.startsWith("/api/") || pathname.startsWith("/.well-known/")) {
        return c.notFound();
      }
      c.header("Cache-Control", "no-cache");
      return c.html(indexHtml);
    });
  }
}

app.onError((err, c) => {
  if (err instanceof HttpError) {
    const message = err.expose ? err.message : "服务器处理失败";
    return c.json({ error: message }, err.status as 400 | 401 | 403 | 404 | 409 | 413 | 415 | 500 | 502);
  }
  console.error("[server] Unhandled error:", err);
  return c.json({ error: "服务器内部错误" }, 500);
});
