import {
  oauthAuthorizeParamsSchema,
  oauthConsentDecisionInputSchema,
  oauthRegisterInputSchema,
} from "@learning-center/shared";
import { Hono, type Context } from "hono";
import type { ZodError } from "zod";
import { requireAuth, type AppEnv } from "../middleware/auth.js";
import {
  buildAuthorizationServerMetadata,
  buildProtectedResourceMetadata,
  createOAuthAuthCode,
  DEFAULT_OAUTH_SCOPE,
  describeRedirectHost,
  exchangeAuthorizationCode,
  findOAuthClient,
  isValidCodeChallenge,
  isValidMcpResource,
  matchesRegisteredRedirectUri,
  MCP_RESOURCE_PATH,
  registerOAuthClient,
  resolveRequestOrigin,
  revokeOAuthToken,
  rotateRefreshToken,
  verifyClientSecret,
} from "../services/oauth.js";

function formatZodError(err: ZodError): string {
  const first = err.issues[0];
  if (!first) return "请求参数校验失败";
  const path = first.path.join(".");
  return path ? `${path}: ${first.message}` : first.message;
}

function setNoStoreHeaders(c: Context) {
  c.header("Cache-Control", "no-store");
  c.header("Pragma", "no-cache");
}

function appendQueryParams(baseUri: string, params: Record<string, string | undefined>): string {
  const url = new URL(baseUri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      url.searchParams.set(key, value);
    }
  }
  return url.toString();
}

async function parseFormOrJsonBody(c: Context): Promise<Record<string, unknown>> {
  const contentType = c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (contentType === "application/json") {
    try {
      const parsed = await c.req.json();
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  // Default to application/x-www-form-urlencoded (OAuth 2.1 standard)
  try {
    const rawText = await c.req.text();
    const params = new URLSearchParams(rawText);
    const result: Record<string, unknown> = {};
    for (const [key, value] of params.entries()) {
      result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

function parseBasicAuthHeader(
  authHeader: string | undefined,
): { clientId: string; clientSecret: string } | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Basic\s+(.+)$/i);
  if (!match?.[1]) return null;

  try {
    const decoded = Buffer.from(match[1].trim(), "base64").toString("utf8");
    const colonIdx = decoded.indexOf(":");
    if (colonIdx < 0) return null;
    const rawId = decoded.slice(0, colonIdx);
    const rawSecret = decoded.slice(colonIdx + 1);
    const safeDecode = (v: string) => {
      try {
        return decodeURIComponent(v.replace(/\+/g, "%20"));
      } catch {
        return v;
      }
    };
    return {
      clientId: safeDecode(rawId),
      clientSecret: safeDecode(rawSecret),
    };
  } catch {
    return null;
  }
}

async function authenticateOAuthClient(
  c: Context,
  body: Record<string, unknown>,
): Promise<
  | {
      ok: true;
      client: NonNullable<Awaited<ReturnType<typeof findOAuthClient>>>;
    }
  | {
      ok: false;
      status: 400 | 401;
      error: string;
      errorDescription: string;
      wwwAuthenticateBasic?: boolean;
    }
> {
  const basic = parseBasicAuthHeader(c.req.header("authorization"));
  const bodyClientId = typeof body.client_id === "string" ? body.client_id.trim() : "";
  const bodyClientSecret = typeof body.client_secret === "string" ? body.client_secret : "";

  if (basic && bodyClientId && basic.clientId !== bodyClientId) {
    return {
      ok: false,
      status: 400,
      error: "invalid_request",
      errorDescription: "Authorization Basic 与请求体中的 client_id 不一致",
    };
  }

  const clientId = basic?.clientId || bodyClientId;
  const clientSecret = basic ? basic.clientSecret : bodyClientSecret;

  if (!clientId) {
    return {
      ok: false,
      status: 401,
      error: "invalid_client",
      errorDescription: "缺少 client_id",
      wwwAuthenticateBasic: true,
    };
  }

  const client = await findOAuthClient(clientId);
  if (!client) {
    return {
      ok: false,
      status: 401,
      error: "invalid_client",
      errorDescription: "未知的 OAuth 客户端",
      wwwAuthenticateBasic: true,
    };
  }

  if (client.tokenEndpointAuthMethod !== "none") {
    if (!clientSecret || !verifyClientSecret(clientSecret, client.clientSecretHash)) {
      return {
        ok: false,
        status: 401,
        error: "invalid_client",
        errorDescription: "客户端密钥校验失败",
        wwwAuthenticateBasic: true,
      };
    }
  }

  return { ok: true, client };
}

async function validateAuthorizeQuery(
  rawQuery: Record<string, string | undefined>,
  origin: string,
) {
  const clientId = rawQuery.client_id?.trim() ?? "";
  const redirectUri = rawQuery.redirect_uri?.trim() ?? "";

  if (!clientId || !redirectUri) {
    return {
      ok: false as const,
      redirectAllowed: false as const,
      error: "invalid_request",
      errorDescription: "缺少必要参数 client_id 或 redirect_uri",
    };
  }

  const client = await findOAuthClient(clientId);
  if (!client || !matchesRegisteredRedirectUri(redirectUri, client.redirectUris)) {
    return {
      ok: false as const,
      redirectAllowed: false as const,
      error: "invalid_request",
      errorDescription: "无效的 client_id 或未注册的 redirect_uri",
    };
  }

  const parsed = oauthAuthorizeParamsSchema.safeParse({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: rawQuery.response_type ?? "",
    code_challenge: rawQuery.code_challenge ?? "",
    code_challenge_method: rawQuery.code_challenge_method ?? "",
    state: rawQuery.state,
    scope: rawQuery.scope,
    resource: rawQuery.resource,
  });

  if (!parsed.success) {
    return {
      ok: false as const,
      redirectAllowed: true as const,
      redirectUri,
      state: rawQuery.state,
      error: "invalid_request",
      errorDescription: formatZodError(parsed.error),
    };
  }

  const data = parsed.data;
  if (data.response_type !== "code") {
    return {
      ok: false as const,
      redirectAllowed: true as const,
      redirectUri,
      state: data.state,
      error: "unsupported_response_type",
      errorDescription: "仅支持 response_type=code",
    };
  }

  if (data.code_challenge_method !== "S256" || !isValidCodeChallenge(data.code_challenge)) {
    return {
      ok: false as const,
      redirectAllowed: true as const,
      redirectUri,
      state: data.state,
      error: "invalid_request",
      errorDescription: "仅支持 PKCE S256 且 code_challenge 格式必须合法",
    };
  }

  if (!isValidMcpResource(data.resource, origin)) {
    return {
      ok: false as const,
      redirectAllowed: true as const,
      redirectUri,
      state: data.state,
      error: "invalid_target",
      errorDescription: "请求的 resource 与本 MCP 服务不匹配",
    };
  }

  return {
    ok: true as const,
    client,
    params: data,
  };
}

// Well-known discovery routes (mounted at /.well-known)
export const wellKnownRoutes = new Hono<AppEnv>();

wellKnownRoutes.get("/oauth-protected-resource", (c) => {
  const origin = resolveRequestOrigin(c.req.raw);
  return c.json(buildProtectedResourceMetadata(origin));
});

wellKnownRoutes.get(`/oauth-protected-resource${MCP_RESOURCE_PATH}`, (c) => {
  const origin = resolveRequestOrigin(c.req.raw);
  return c.json(buildProtectedResourceMetadata(origin));
});

wellKnownRoutes.get(`/oauth-protected-resource${MCP_RESOURCE_PATH}/`, (c) => {
  const origin = resolveRequestOrigin(c.req.raw);
  return c.json(buildProtectedResourceMetadata(origin));
});

wellKnownRoutes.get("/oauth-authorization-server", (c) => {
  const origin = resolveRequestOrigin(c.req.raw);
  return c.json(buildAuthorizationServerMetadata(origin));
});

wellKnownRoutes.get("/openid-configuration", (c) => {
  const origin = resolveRequestOrigin(c.req.raw);
  return c.json(buildAuthorizationServerMetadata(origin));
});

// OAuth 2.1 protocol routes (mounted at /api/oauth)
export const oauthRoutes = new Hono<AppEnv>();

// RFC 7591 Dynamic Client Registration
oauthRoutes.post("/register", async (c) => {
  setNoStoreHeaders(c);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      { error: "invalid_client_metadata", error_description: "请求体必须是合法的 JSON" },
      400,
    );
  }

  const parsed = oauthRegisterInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: "invalid_client_metadata",
        error_description: formatZodError(parsed.error),
      },
      400,
    );
  }

  const result = await registerOAuthClient(parsed.data);
  if (!result.ok) {
    return c.json(
      { error: result.error, error_description: result.errorDescription },
      400,
    );
  }

  return c.json(result.client, 201);
});

// OAuth 2.1 Authorization Endpoint (redirects to SPA consent page)
oauthRoutes.get("/authorize", async (c) => {
  const origin = resolveRequestOrigin(c.req.raw);
  const query = c.req.query();
  const validated = await validateAuthorizeQuery(query, origin);

  if (!validated.ok) {
    if (validated.redirectAllowed) {
      const target = appendQueryParams(validated.redirectUri, {
        error: validated.error,
        error_description: validated.errorDescription,
        state: validated.state,
      });
      return c.redirect(target, 302);
    }
    return c.json(
      { error: validated.error, error_description: validated.errorDescription },
      400,
    );
  }

  const url = new URL(c.req.url);
  return c.redirect(`/oauth/authorize${url.search}`, 302);
});

// Authenticated consent info endpoint for frontend /oauth/authorize page
oauthRoutes.get("/authorize/info", requireAuth, async (c) => {
  const origin = resolveRequestOrigin(c.req.raw);
  const query = c.req.query();
  const validated = await validateAuthorizeQuery(query, origin);

  if (!validated.ok) {
    return c.json({ error: validated.errorDescription }, 400);
  }

  const user = c.get("user");
  return c.json({
    clientId: validated.client.id,
    clientName: validated.client.name,
    redirectUri: validated.params.redirect_uri,
    redirectHost: describeRedirectHost(validated.params.redirect_uri),
    scope: validated.params.scope?.trim() || DEFAULT_OAUTH_SCOPE,
    resource: validated.params.resource ?? null,
    user: {
      name: user.name || "Owner",
      email: user.email,
    },
  });
});

// Authenticated consent decision endpoint (approve / deny)
oauthRoutes.post("/authorize", requireAuth, async (c) => {
  setNoStoreHeaders(c);
  const origin = resolveRequestOrigin(c.req.raw);

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: "请求体必须是合法的 JSON" }, 400);
  }

  const parsed = oauthConsentDecisionInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: formatZodError(parsed.error) }, 400);
  }

  const input = parsed.data;
  const validated = await validateAuthorizeQuery(
    {
      client_id: input.client_id,
      redirect_uri: input.redirect_uri,
      response_type: input.response_type,
      code_challenge: input.code_challenge,
      code_challenge_method: input.code_challenge_method,
      state: input.state,
      scope: input.scope,
      resource: input.resource,
    },
    origin,
  );

  if (!validated.ok) {
    return c.json({ error: validated.errorDescription }, 400);
  }

  if (input.decision === "deny") {
    const redirectTo = appendQueryParams(validated.params.redirect_uri, {
      error: "access_denied",
      error_description: "用户拒绝了授权请求",
      state: validated.params.state,
    });
    return c.json({ redirectTo });
  }

  const ownerId = c.get("ownerId");
  const code = await createOAuthAuthCode({
    clientId: validated.client.id,
    ownerId,
    redirectUri: validated.params.redirect_uri,
    codeChallenge: validated.params.code_challenge,
    scope: validated.params.scope,
    resource: validated.params.resource,
  });

  const redirectTo = appendQueryParams(validated.params.redirect_uri, {
    code,
    state: validated.params.state,
  });

  return c.json({ redirectTo });
});

// OAuth 2.1 Token Endpoint
oauthRoutes.post("/token", async (c) => {
  setNoStoreHeaders(c);
  const body = await parseFormOrJsonBody(c);
  const grantType = typeof body.grant_type === "string" ? body.grant_type.trim() : "";

  const authResult = await authenticateOAuthClient(c, body);
  if (!authResult.ok) {
    if (authResult.wwwAuthenticateBasic) {
      c.header("WWW-Authenticate", 'Basic realm="Learning Center OAuth"');
    }
    return c.json(
      { error: authResult.error, error_description: authResult.errorDescription },
      authResult.status,
    );
  }

  if (grantType === "authorization_code") {
    const code = typeof body.code === "string" ? body.code.trim() : "";
    const redirectUri = typeof body.redirect_uri === "string" ? body.redirect_uri.trim() : "";
    const codeVerifier = typeof body.code_verifier === "string" ? body.code_verifier.trim() : "";
    const resource = typeof body.resource === "string" ? body.resource.trim() : undefined;

    if (!code || !redirectUri || !codeVerifier) {
      return c.json(
        {
          error: "invalid_request",
          error_description: "authorization_code 授权模式需要 code、redirect_uri 与 code_verifier",
        },
        400,
      );
    }

    const exchanged = await exchangeAuthorizationCode({
      code,
      clientId: authResult.client.id,
      redirectUri,
      codeVerifier,
      resource,
    });

    if (!exchanged.ok) {
      return c.json(
        { error: exchanged.error, error_description: exchanged.errorDescription },
        400,
      );
    }

    return c.json(exchanged.tokens, 200);
  }

  if (grantType === "refresh_token") {
    const refreshToken = typeof body.refresh_token === "string" ? body.refresh_token.trim() : "";
    const resource = typeof body.resource === "string" ? body.resource.trim() : undefined;

    if (!refreshToken) {
      return c.json(
        { error: "invalid_request", error_description: "缺少 refresh_token 参数" },
        400,
      );
    }

    const rotated = await rotateRefreshToken({
      refreshToken,
      clientId: authResult.client.id,
      resource,
    });

    if (!rotated.ok) {
      return c.json(
        { error: rotated.error, error_description: rotated.errorDescription },
        400,
      );
    }

    return c.json(rotated.tokens, 200);
  }

  return c.json(
    {
      error: "unsupported_grant_type",
      error_description: "仅支持 authorization_code 与 refresh_token",
    },
    400,
  );
});

// RFC 7009 Token Revocation Endpoint
oauthRoutes.post("/revoke", async (c) => {
  setNoStoreHeaders(c);
  const body = await parseFormOrJsonBody(c);
  const token = typeof body.token === "string" ? body.token.trim() : "";

  if (token) {
    // Best-effort client scoping if client credentials were provided
    const basic = parseBasicAuthHeader(c.req.header("authorization"));
    const clientId =
      basic?.clientId || (typeof body.client_id === "string" ? body.client_id.trim() : undefined);
    await revokeOAuthToken(token, clientId || undefined);
  }

  return c.json({ revoked: true }, 200);
});
