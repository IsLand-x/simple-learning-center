import { createMiddleware } from "hono/factory";
import { auth, type AuthSession, type AuthUser } from "../auth.js";
import { verifyMcpToken } from "../mcp-tokens.js";

export type AppEnv = {
  Variables: {
    user: AuthUser;
    session: AuthSession["session"];
    ownerId: string;
  };
};

export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const session = await auth.api.getSession({
    headers: c.req.raw.headers,
  });

  if (!session) {
    return c.json({ error: "登录状态已失效，请重新登录" }, 401);
  }

  c.set("user", session.user);
  c.set("session", session.session);
  c.set("ownerId", session.user.id);
  await next();
});

export async function resolveOwnerIdFromAuthOrMcpToken(headers: Headers): Promise<string | null> {
  const authHeader = headers.get("authorization") ?? "";
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const rawToken = bearerMatch?.[1]?.trim() || headers.get("x-api-key")?.trim() || "";

  if (rawToken) {
    const verified = await verifyMcpToken(rawToken);
    return verified?.ownerId ?? null;
  }

  const session = await auth.api.getSession({ headers });
  return session?.user?.id ?? null;
}

export function createRequireAuthOrMcpToken(options?: { jsonRpcError?: boolean }) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const ownerId = await resolveOwnerIdFromAuthOrMcpToken(c.req.raw.headers);
    if (!ownerId) {
      if (options?.jsonRpcError) {
        return c.json(
          {
            jsonrpc: "2.0",
            id: null,
            error: { code: -32001, message: "Unauthorized: valid MCP Bearer token required" },
          },
          401,
        );
      }
      c.header("WWW-Authenticate", "Bearer");
      return c.json({ error: "OpenAPI / MCP Token 无效或未配置" }, 401);
    }

    c.set("ownerId", ownerId);
    await next();
  });
}

export const requireAuthOrMcpToken = createRequireAuthOrMcpToken();
