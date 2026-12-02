import { createMiddleware } from "hono/factory";
import { auth, type AuthSession, type AuthUser } from "../auth.js";
import { verifyMcpToken } from "../mcp-tokens.js";
import {
  buildProtectedResourceMetadataUrl,
  DEFAULT_OAUTH_SCOPE,
  MCP_REALM,
  resolveRequestOrigin,
  verifyOAuthAccessToken,
} from "../services/oauth.js";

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

export async function resolveAuthOrMcpToken(
  headers: Headers,
): Promise<{ ownerId: string | null; hadBearerToken: boolean }> {
  const authHeader = headers.get("authorization") ?? "";
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const rawToken = bearerMatch?.[1]?.trim() || headers.get("x-api-key")?.trim() || "";

  if (rawToken) {
    const staticToken = await verifyMcpToken(rawToken);
    if (staticToken) {
      return { ownerId: staticToken.ownerId, hadBearerToken: true };
    }
    const oauthToken = await verifyOAuthAccessToken(rawToken);
    if (oauthToken) {
      return { ownerId: oauthToken.ownerId, hadBearerToken: true };
    }
    return { ownerId: null, hadBearerToken: true };
  }

  const session = await auth.api.getSession({ headers });
  return { ownerId: session?.user?.id ?? null, hadBearerToken: false };
}

export async function resolveOwnerIdFromAuthOrMcpToken(headers: Headers): Promise<string | null> {
  const resolved = await resolveAuthOrMcpToken(headers);
  return resolved.ownerId;
}

export function createRequireAuthOrMcpToken(options?: { jsonRpcError?: boolean }) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const { ownerId, hadBearerToken } = await resolveAuthOrMcpToken(c.req.raw.headers);
    if (!ownerId) {
      if (options?.jsonRpcError) {
        const origin = resolveRequestOrigin(c.req.raw);
        const resourceMetadata = buildProtectedResourceMetadataUrl(origin);
        const challengeParts = [
          `Bearer realm="${MCP_REALM}"`,
          `resource_metadata="${resourceMetadata}"`,
          `scope="${DEFAULT_OAUTH_SCOPE}"`,
        ];
        if (hadBearerToken) {
          challengeParts.push('error="invalid_token"');
        }
        c.header("WWW-Authenticate", challengeParts.join(", "));
        return c.json(
          {
            jsonrpc: "2.0",
            id: null,
            error: { code: -32001, message: "Unauthorized: valid MCP Bearer token required" },
          },
          401,
        );
      }
      c.header(
        "WWW-Authenticate",
        hadBearerToken ? 'Bearer error="invalid_token"' : "Bearer",
      );
      return c.json({ error: "OpenAPI / MCP Token 无效或未配置" }, 401);
    }

    c.set("ownerId", ownerId);
    await next();
  });
}

export const requireAuthOrMcpToken = createRequireAuthOrMcpToken();
