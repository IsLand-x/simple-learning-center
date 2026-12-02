import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type {
  OAuthAuthorizedAppItem,
  OAuthRegisterInput,
  OAuthTokenEndpointAuthMethod,
} from "@learning-center/shared";
import { prisma } from "../db.js";

export const MCP_RESOURCE_PATH = "/api/openapi/mcp";
export const MCP_REALM = "Learning Center MCP";
export const DEFAULT_OAUTH_SCOPE = "mcp";
export const ACCESS_TOKEN_TTL_SECONDS = 3600;
export const ACCESS_TOKEN_TTL_MS = ACCESS_TOKEN_TTL_SECONDS * 1000;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const AUTH_CODE_TTL_MS = 5 * 60 * 1000;

const FORBIDDEN_SCHEMES = new Set([
  "javascript:",
  "data:",
  "vbscript:",
  "file:",
  "blob:",
  "about:",
]);

const CUSTOM_SCHEME_RE = /^[a-z][a-z0-9+.-]*:$/i;
const PKCE_CHALLENGE_RE = /^[A-Za-z0-9_-]{43,128}$/;
const PKCE_VERIFIER_RE = /^[A-Za-z0-9\-._~]{43,128}$/;

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function safeEqualUtf8(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function resolveRequestOrigin(req: Request): string {
  const url = new URL(req.url);
  const rawForwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const rawHost = rawForwardedHost || req.headers.get("host")?.trim();
  const rawForwardedProto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const proto =
    rawForwardedProto === "http" || rawForwardedProto === "https"
      ? rawForwardedProto
      : url.protocol.replace(":", "").toLowerCase();

  if (rawHost && (proto === "http" || proto === "https")) {
    try {
      return new URL(`${proto}://${rawHost}`).origin;
    } catch {
      // fall through to req.url origin
    }
  }
  return url.origin;
}

export function buildMcpResourceUrl(origin: string): string {
  return `${origin}${MCP_RESOURCE_PATH}`;
}

export function buildProtectedResourceMetadataUrl(origin: string): string {
  return `${origin}/.well-known/oauth-protected-resource${MCP_RESOURCE_PATH}`;
}

export function buildProtectedResourceMetadata(origin: string) {
  return {
    resource: buildMcpResourceUrl(origin),
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
    scopes_supported: [DEFAULT_OAUTH_SCOPE],
  };
}

export function buildAuthorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: [DEFAULT_OAUTH_SCOPE],
  };
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "::1" || lower === "[::1]";
}

export function validateRedirectUri(raw: string): boolean {
  if (!raw || raw.length > 4000) return false;
  if (raw.includes("#") || /\s/.test(raw)) return false;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }

  if (parsed.hash) return false;
  const protocol = parsed.protocol.toLowerCase();
  if (FORBIDDEN_SCHEMES.has(protocol)) return false;

  if (protocol === "https:") {
    return Boolean(parsed.hostname);
  }

  if (protocol === "http:") {
    return isLoopbackHost(parsed.hostname);
  }

  return CUSTOM_SCHEME_RE.test(protocol);
}

export function matchesRegisteredRedirectUri(requested: string, registeredUris: string[]): boolean {
  if (registeredUris.includes(requested)) return true;

  let reqUrl: URL;
  try {
    reqUrl = new URL(requested);
  } catch {
    return false;
  }

  if (reqUrl.protocol !== "http:" || !isLoopbackHost(reqUrl.hostname) || reqUrl.hash) {
    return false;
  }

  // RFC 8252 Section 7.3: allow any port for loopback redirect URIs
  for (const reg of registeredUris) {
    try {
      const regUrl = new URL(reg);
      if (
        regUrl.protocol === "http:" &&
        isLoopbackHost(regUrl.hostname) &&
        regUrl.hostname.toLowerCase() === reqUrl.hostname.toLowerCase() &&
        regUrl.pathname === reqUrl.pathname &&
        regUrl.search === reqUrl.search &&
        !regUrl.hash
      ) {
        return true;
      }
    } catch {
      // skip invalid
    }
  }

  return false;
}

export function describeRedirectHost(redirectUri: string): string {
  try {
    const parsed = new URL(redirectUri);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.host;
    }
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/$/, "");
  } catch {
    return redirectUri;
  }
}

export function normalizeResourceUri(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.hash) return null;
    const normalizedPath =
      parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, "") : parsed.pathname;
    return `${parsed.origin}${normalizedPath}`;
  } catch {
    return null;
  }
}

export function isValidMcpResource(resource: string | undefined, origin: string): boolean {
  if (!resource) return true;
  const normalized = normalizeResourceUri(resource);
  if (!normalized) return false;
  const expected = normalizeResourceUri(buildMcpResourceUrl(origin));
  return normalized === expected;
}

export function isValidCodeChallenge(challenge: string): boolean {
  return PKCE_CHALLENGE_RE.test(challenge);
}

export function verifyPkceS256(codeVerifier: string, codeChallenge: string): boolean {
  if (!PKCE_VERIFIER_RE.test(codeVerifier)) return false;
  const computed = createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
  return safeEqualUtf8(computed, codeChallenge);
}

export function verifyClientSecret(rawSecret: string, storedHash: string | null): boolean {
  if (!rawSecret || !storedHash) return false;
  return safeEqualHex(sha256Hex(rawSecret), storedHash);
}

export function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is string => typeof v === "string");
    }
  } catch {
    // ignore malformed json
  }
  return [];
}

export async function registerOAuthClient(input: OAuthRegisterInput) {
  for (const uri of input.redirect_uris) {
    if (!validateRedirectUri(uri)) {
      return {
        ok: false as const,
        error: "invalid_redirect_uri",
        errorDescription: `不支持的 redirect_uri: ${uri}`,
      };
    }
  }

  const clientId = `lc_oauth_${randomBytes(16).toString("base64url")}`;
  const clientName = input.client_name?.trim() || "MCP Client";
  const authMethod: OAuthTokenEndpointAuthMethod = input.token_endpoint_auth_method ?? "none";
  const grantTypes = input.grant_types?.length
    ? input.grant_types
    : ["authorization_code", "refresh_token"];
  const responseTypes = input.response_types?.length ? input.response_types : ["code"];
  const scope = input.scope?.trim() || DEFAULT_OAUTH_SCOPE;
  const now = Date.now();

  let clientSecret: string | undefined;
  let clientSecretHash: string | null = null;
  if (authMethod === "client_secret_post" || authMethod === "client_secret_basic") {
    clientSecret = `lc_secret_${randomBytes(32).toString("base64url")}`;
    clientSecretHash = sha256Hex(clientSecret);
  }

  await prisma.oAuthClient.create({
    data: {
      id: clientId,
      name: clientName,
      redirectUrisJson: JSON.stringify(input.redirect_uris),
      grantTypesJson: JSON.stringify(grantTypes),
      responseTypesJson: JSON.stringify(responseTypes),
      tokenEndpointAuthMethod: authMethod,
      clientSecretHash,
      scope,
      createdAt: now,
    },
  });

  return {
    ok: true as const,
    client: {
      client_id: clientId,
      client_id_issued_at: Math.floor(now / 1000),
      client_name: clientName,
      redirect_uris: input.redirect_uris,
      grant_types: grantTypes,
      response_types: responseTypes,
      token_endpoint_auth_method: authMethod,
      scope,
      ...(clientSecret
        ? {
            client_secret: clientSecret,
            client_secret_expires_at: 0,
          }
        : {}),
    },
  };
}

export async function findOAuthClient(clientId: string) {
  const row = await prisma.oAuthClient.findUnique({ where: { id: clientId } });
  if (!row) return null;
  return {
    ...row,
    redirectUris: parseJsonStringArray(row.redirectUrisJson),
    grantTypes: parseJsonStringArray(row.grantTypesJson),
    responseTypes: parseJsonStringArray(row.responseTypesJson),
  };
}

export async function createOAuthAuthCode(params: {
  clientId: string;
  ownerId: string;
  redirectUri: string;
  codeChallenge: string;
  scope?: string;
  resource?: string;
}): Promise<string> {
  const code = `lc_code_${randomBytes(32).toString("base64url")}`;
  const now = Date.now();
  await prisma.oAuthAuthCode.create({
    data: {
      id: randomUUID(),
      codeHash: sha256Hex(code),
      clientId: params.clientId,
      ownerId: params.ownerId,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      codeChallengeMethod: "S256",
      scope: params.scope?.trim() || DEFAULT_OAUTH_SCOPE,
      resource: params.resource ? normalizeResourceUri(params.resource) : null,
      expiresAt: now + AUTH_CODE_TTL_MS,
      createdAt: now,
    },
  });
  return code;
}

export async function issueOAuthTokens(params: {
  clientId: string;
  ownerId: string;
  scope: string;
  resource: string | null;
}) {
  const accessToken = `lc_oat_${randomBytes(32).toString("base64url")}`;
  const refreshToken = `lc_ort_${randomBytes(32).toString("base64url")}`;
  const now = Date.now();

  await prisma.oAuthToken.create({
    data: {
      id: randomUUID(),
      clientId: params.clientId,
      ownerId: params.ownerId,
      accessTokenHash: sha256Hex(accessToken),
      refreshTokenHash: sha256Hex(refreshToken),
      scope: params.scope || DEFAULT_OAUTH_SCOPE,
      resource: params.resource,
      accessExpiresAt: now + ACCESS_TOKEN_TTL_MS,
      refreshExpiresAt: now + REFRESH_TOKEN_TTL_MS,
      lastUsedAt: null,
      createdAt: now,
    },
  });

  return {
    access_token: accessToken,
    token_type: "Bearer" as const,
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: refreshToken,
    scope: params.scope || DEFAULT_OAUTH_SCOPE,
  };
}

export async function exchangeAuthorizationCode(params: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
  resource?: string;
}) {
  const codeHash = sha256Hex(params.code);
  const authCode = await prisma.oAuthAuthCode.findUnique({ where: { codeHash } });
  if (!authCode) {
    return {
      ok: false as const,
      error: "invalid_grant",
      errorDescription: "授权码无效或已被使用",
    };
  }

  // Delete immediately before validation to guarantee single-use & prevent replay
  const deleted = await prisma.oAuthAuthCode.deleteMany({ where: { id: authCode.id } });
  if (deleted.count === 0) {
    return {
      ok: false as const,
      error: "invalid_grant",
      errorDescription: "授权码无效或已被使用",
    };
  }

  if (authCode.expiresAt <= Date.now()) {
    return {
      ok: false as const,
      error: "invalid_grant",
      errorDescription: "授权码已过期",
    };
  }

  if (authCode.clientId !== params.clientId) {
    return {
      ok: false as const,
      error: "invalid_grant",
      errorDescription: "client_id 与授权码不匹配",
    };
  }

  if (authCode.redirectUri !== params.redirectUri) {
    return {
      ok: false as const,
      error: "invalid_grant",
      errorDescription: "redirect_uri 与授权码不匹配",
    };
  }

  if (params.resource && authCode.resource) {
    const normalizedReqResource = normalizeResourceUri(params.resource);
    if (!normalizedReqResource || normalizedReqResource !== authCode.resource) {
      return {
        ok: false as const,
        error: "invalid_target",
        errorDescription: "resource 与授权码不匹配",
      };
    }
  }

  if (!verifyPkceS256(params.codeVerifier, authCode.codeChallenge)) {
    return {
      ok: false as const,
      error: "invalid_grant",
      errorDescription: "PKCE code_verifier 校验失败",
    };
  }

  const tokens = await issueOAuthTokens({
    clientId: authCode.clientId,
    ownerId: authCode.ownerId,
    scope: authCode.scope,
    resource: authCode.resource,
  });

  return { ok: true as const, tokens };
}

export async function rotateRefreshToken(params: {
  refreshToken: string;
  clientId: string;
  resource?: string;
}) {
  const refreshHash = sha256Hex(params.refreshToken);
  const existing = await prisma.oAuthToken.findUnique({
    where: { refreshTokenHash: refreshHash },
  });

  if (!existing || existing.clientId !== params.clientId) {
    return {
      ok: false as const,
      error: "invalid_grant",
      errorDescription: "refresh_token 无效或已失效",
    };
  }

  if (existing.refreshExpiresAt <= Date.now()) {
    await prisma.oAuthToken.deleteMany({ where: { id: existing.id } });
    return {
      ok: false as const,
      error: "invalid_grant",
      errorDescription: "refresh_token 已过期",
    };
  }

  if (params.resource && existing.resource) {
    const normalized = normalizeResourceUri(params.resource);
    if (!normalized || normalized !== existing.resource) {
      return {
        ok: false as const,
        error: "invalid_target",
        errorDescription: "resource 与令牌不匹配",
      };
    }
  }

  const newAccessToken = `lc_oat_${randomBytes(32).toString("base64url")}`;
  const newRefreshToken = `lc_ort_${randomBytes(32).toString("base64url")}`;
  const now = Date.now();

  const rotated = await prisma.$transaction(async (tx) => {
    const deleted = await tx.oAuthToken.deleteMany({ where: { id: existing.id } });
    if (deleted.count === 0) return false;
    await tx.oAuthToken.create({
      data: {
        id: randomUUID(),
        clientId: existing.clientId,
        ownerId: existing.ownerId,
        accessTokenHash: sha256Hex(newAccessToken),
        refreshTokenHash: sha256Hex(newRefreshToken),
        scope: existing.scope,
        resource: existing.resource,
        accessExpiresAt: now + ACCESS_TOKEN_TTL_MS,
        refreshExpiresAt: now + REFRESH_TOKEN_TTL_MS,
        lastUsedAt: existing.lastUsedAt,
        createdAt: now,
      },
    });
    return true;
  });

  if (!rotated) {
    return {
      ok: false as const,
      error: "invalid_grant",
      errorDescription: "refresh_token 已被使用",
    };
  }

  return {
    ok: true as const,
    tokens: {
      access_token: newAccessToken,
      token_type: "Bearer" as const,
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: newRefreshToken,
      scope: existing.scope || DEFAULT_OAUTH_SCOPE,
    },
  };
}

export async function revokeOAuthToken(rawToken: string, clientId?: string): Promise<void> {
  const trimmed = rawToken.trim();
  if (!trimmed) return;
  const hash = sha256Hex(trimmed);
  await prisma.oAuthToken.deleteMany({
    where: {
      ...(clientId ? { clientId } : {}),
      OR: [{ accessTokenHash: hash }, { refreshTokenHash: hash }],
    },
  });
}

export async function verifyOAuthAccessToken(
  rawToken: string,
): Promise<{ ownerId: string; tokenId: string; clientId: string } | null> {
  const trimmed = rawToken.trim();
  if (!trimmed) return null;

  const accessTokenHash = sha256Hex(trimmed);
  const row = await prisma.oAuthToken.findUnique({
    where: { accessTokenHash },
    select: { id: true, ownerId: true, clientId: true, accessExpiresAt: true },
  });

  if (!row) return null;
  if (row.accessExpiresAt <= Date.now()) {
    return null;
  }

  await prisma.oAuthToken.update({
    where: { id: row.id },
    data: { lastUsedAt: Date.now() },
  });

  return { ownerId: row.ownerId, tokenId: row.id, clientId: row.clientId };
}

export async function listAuthorizedOAuthApps(ownerId: string): Promise<OAuthAuthorizedAppItem[]> {
  const now = Date.now();
  const tokens = await prisma.oAuthToken.findMany({
    where: {
      ownerId,
      refreshExpiresAt: { gt: now },
    },
    include: {
      client: true,
    },
    orderBy: { createdAt: "desc" },
  });

  const byClient = new Map<
    string,
    {
      clientId: string;
      clientName: string;
      redirectUris: string[];
      scope: string;
      lastUsedAt: number | null;
      createdAt: number;
      activeTokenCount: number;
    }
  >();

  for (const token of tokens) {
    const existing = byClient.get(token.clientId);
    if (!existing) {
      byClient.set(token.clientId, {
        clientId: token.clientId,
        clientName: token.client.name,
        redirectUris: parseJsonStringArray(token.client.redirectUrisJson),
        scope: token.scope,
        lastUsedAt: token.lastUsedAt,
        createdAt: token.createdAt,
        activeTokenCount: 1,
      });
    } else {
      existing.activeTokenCount += 1;
      if (token.createdAt < existing.createdAt) {
        existing.createdAt = token.createdAt;
      }
      if (
        token.lastUsedAt !== null &&
        (existing.lastUsedAt === null || token.lastUsedAt > existing.lastUsedAt)
      ) {
        existing.lastUsedAt = token.lastUsedAt;
      }
    }
  }

  return Array.from(byClient.values())
    .sort((a, b) => (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt))
    .map((item) => ({
      clientId: item.clientId,
      clientName: item.clientName,
      redirectUris: item.redirectUris,
      scope: item.scope,
      lastUsedAt: item.lastUsedAt ? new Date(item.lastUsedAt).toISOString() : null,
      createdAt: new Date(item.createdAt).toISOString(),
      activeTokenCount: item.activeTokenCount,
    }));
}

export async function revokeAuthorizedOAuthApp(ownerId: string, clientId: string): Promise<boolean> {
  const [tokensResult] = await prisma.$transaction([
    prisma.oAuthToken.deleteMany({ where: { ownerId, clientId } }),
    prisma.oAuthAuthCode.deleteMany({ where: { ownerId, clientId } }),
  ]);
  return tokensResult.count > 0;
}
