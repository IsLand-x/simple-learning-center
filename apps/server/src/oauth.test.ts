import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

function generatePkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier, "ascii").digest("base64url");
  return { verifier, challenge };
}

test("OAuth 2.1 MCP end-to-end: discovery, DCR, PKCE S256, long state, rotation, revocation, Basic auth", async () => {
  const tempDir = mkdtempSync(path.join(tmpdir(), "lc-oauth-test-"));
  const dbPath = path.join(tempDir, "test-oauth.db");

  try {
    process.env.DATABASE_URL = `file:${dbPath}`;
    process.env.DATA_DIR = tempDir;
    process.env.OWNER_EMAIL = "owner@test.local";
    process.env.OWNER_PASSWORD = "test-strong-password-123";
    process.env.BETTER_AUTH_SECRET = "test-secret-key-at-least-32-characters-long";

    execFileSync("pnpm", ["exec", "prisma", "db", "push"], {
      cwd: path.resolve(import.meta.dirname, ".."),
      env: process.env,
      stdio: "pipe",
    });

    const { initDatabase, prisma } = await import("./db.js");
    const { bootstrapOwner } = await import("./auth.js");
    const { app } = await import("./app.js");

    await initDatabase();
    await bootstrapOwner();

    const proxyHeaders = {
      "X-Forwarded-Proto": "https",
      "X-Forwarded-Host": "books.example.com",
    };

    // 1. 401 WWW-Authenticate challenge on POST / GET / DELETE /api/openapi/mcp
    for (const method of ["POST", "GET", "DELETE"] as const) {
      const res = await app.request("/api/openapi/mcp", {
        method,
        headers: {
          ...proxyHeaders,
          Origin: "https://gemini.google.com",
        },
      });
      assert.equal(res.status, 401, `Expected 401 for ${method} /api/openapi/mcp`);
      const wwwAuth = res.headers.get("www-authenticate") ?? "";
      assert.ok(wwwAuth.includes('Bearer realm="Learning Center MCP"'), wwwAuth);
      assert.ok(
        wwwAuth.includes(
          'resource_metadata="https://books.example.com/.well-known/oauth-protected-resource/api/openapi/mcp"',
        ),
        wwwAuth,
      );
      assert.ok(wwwAuth.includes('scope="mcp"'), wwwAuth);
      assert.ok(!wwwAuth.includes('error="invalid_token"'), wwwAuth);
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
      assert.ok(
        (res.headers.get("access-control-expose-headers") ?? "").includes("WWW-Authenticate"),
      );
    }

    // Invalid Bearer token triggers error="invalid_token"
    const invalidBearerRes = await app.request("/api/openapi/mcp", {
      method: "POST",
      headers: {
        ...proxyHeaders,
        Authorization: "Bearer invalid-expired-token",
      },
    });
    assert.equal(invalidBearerRes.status, 401);
    assert.ok(
      (invalidBearerRes.headers.get("www-authenticate") ?? "").includes('error="invalid_token"'),
    );

    // 2. RFC 9728 & RFC 8414 / OIDC discovery metadata
    for (const wellKnownPath of [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/api/openapi/mcp",
      "/.well-known/oauth-protected-resource/api/openapi/mcp/",
    ]) {
      const res = await app.request(wellKnownPath, { headers: proxyHeaders });
      assert.equal(res.status, 200, `Expected 200 for ${wellKnownPath}`);
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
      const body = (await res.json()) as {
        resource: string;
        authorization_servers: string[];
        bearer_methods_supported: string[];
        scopes_supported: string[];
      };
      assert.equal(body.resource, "https://books.example.com/api/openapi/mcp");
      assert.deepEqual(body.authorization_servers, ["https://books.example.com"]);
      assert.deepEqual(body.bearer_methods_supported, ["header"]);
      assert.deepEqual(body.scopes_supported, ["mcp"]);
    }

    for (const asPath of [
      "/.well-known/oauth-authorization-server",
      "/.well-known/openid-configuration",
    ]) {
      const res = await app.request(asPath, { headers: proxyHeaders });
      assert.equal(res.status, 200, `Expected 200 for ${asPath}`);
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
      const body = (await res.json()) as {
        issuer: string;
        authorization_endpoint: string;
        token_endpoint: string;
        registration_endpoint: string;
        revocation_endpoint: string;
        response_types_supported: string[];
        grant_types_supported: string[];
        token_endpoint_auth_methods_supported: string[];
        code_challenge_methods_supported: string[];
      };
      assert.equal(body.issuer, "https://books.example.com");
      assert.equal(body.authorization_endpoint, "https://books.example.com/api/oauth/authorize");
      assert.equal(body.token_endpoint, "https://books.example.com/api/oauth/token");
      assert.equal(body.registration_endpoint, "https://books.example.com/api/oauth/register");
      assert.equal(body.revocation_endpoint, "https://books.example.com/api/oauth/revoke");
      assert.deepEqual(body.response_types_supported, ["code"]);
      assert.deepEqual(body.grant_types_supported, ["authorization_code", "refresh_token"]);
      assert.deepEqual(body.token_endpoint_auth_methods_supported, [
        "none",
        "client_secret_post",
        "client_secret_basic",
      ]);
      assert.deepEqual(body.code_challenge_methods_supported, ["S256"]);
    }

    // 3. DCR rejects unsafe redirect_uris
    for (const badUri of [
      "javascript:alert(1)",
      "data:text/html,hi",
      "https://client.example.com/cb#frag",
      "http://evil.example.com/cb",
    ]) {
      const badRes = await app.request("/api/oauth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Bad Client",
          redirect_uris: [badUri],
        }),
      });
      assert.equal(badRes.status, 400, `Expected 400 for bad redirect_uri: ${badUri}`);
    }

    // Register public client with https, loopback, and native custom scheme
    const regPublicRes = await app.request("/api/oauth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Google Gemini",
        redirect_uris: [
          "https://gemini.google.com/oauth/callback",
          "http://127.0.0.1:4321/callback",
          "cursor://anysphere.cursor-retrieval/oauth",
        ],
        token_endpoint_auth_method: "none",
      }),
    });
    assert.equal(regPublicRes.status, 201);
    assert.equal(regPublicRes.headers.get("access-control-allow-origin"), "*");
    const publicClient = (await regPublicRes.json()) as {
      client_id: string;
      client_secret?: string;
    };
    assert.ok(publicClient.client_id);
    assert.equal(publicClient.client_secret, undefined);

    // 4. Open redirect protection on GET /api/oauth/authorize
    const invalidClientAuthRes = await app.request(
      "/api/oauth/authorize?client_id=unknown&redirect_uri=https://evil.com/cb&response_type=code&code_challenge=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&code_challenge_method=S256",
    );
    assert.equal(invalidClientAuthRes.status, 400);

    const unregisteredUriRes = await app.request(
      `/api/oauth/authorize?client_id=${encodeURIComponent(publicClient.client_id)}&redirect_uri=${encodeURIComponent("https://evil.com/cb")}&response_type=code&code_challenge=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&code_challenge_method=S256`,
    );
    assert.equal(unregisteredUriRes.status, 400);

    // 5. Sign in as owner to complete consent flow
    const loginRes = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner@test.local",
        password: "test-strong-password-123",
      }),
    });
    assert.equal(loginRes.status, 200);
    const cookieHeader = (loginRes.headers.get("set-cookie") ?? "").split(";")[0]!;

    // Long state parameter (e.g. 5000 chars like Google Gemini) + RFC 8252 loopback dynamic port
    const longState = "s".repeat(5000);
    const pkce1 = generatePkce();
    const loopbackDynamicRedirect = "http://127.0.0.1:59876/callback";
    const authorizeQuery = new URLSearchParams({
      client_id: publicClient.client_id,
      redirect_uri: loopbackDynamicRedirect,
      response_type: "code",
      code_challenge: pkce1.challenge,
      code_challenge_method: "S256",
      state: longState,
      scope: "mcp",
      resource: "https://books.example.com/api/openapi/mcp",
    });

    const getAuthRes = await app.request(`/api/oauth/authorize?${authorizeQuery.toString()}`, {
      headers: proxyHeaders,
    });
    assert.equal(getAuthRes.status, 302);
    const consentLocation = getAuthRes.headers.get("location") ?? "";
    assert.ok(consentLocation.startsWith("/oauth/authorize?"), consentLocation);

    // Fetch consent info
    const infoRes = await app.request(`/api/oauth/authorize/info?${authorizeQuery.toString()}`, {
      headers: { ...proxyHeaders, Cookie: cookieHeader },
    });
    assert.equal(infoRes.status, 200);
    const infoBody = (await infoRes.json()) as { clientName: string; user: { email: string } };
    assert.equal(infoBody.clientName, "Google Gemini");
    assert.equal(infoBody.user.email, "owner@test.local");

    // Approve with wrong PKCE verifier test first (also verifies single-use code deletion on failure)
    const approveRes1 = await app.request("/api/oauth/authorize", {
      method: "POST",
      headers: { ...proxyHeaders, Cookie: cookieHeader, "Content-Type": "application/json" },
      body: JSON.stringify({
        decision: "approve",
        client_id: publicClient.client_id,
        redirect_uri: loopbackDynamicRedirect,
        response_type: "code",
        code_challenge: pkce1.challenge,
        code_challenge_method: "S256",
        state: longState,
        scope: "mcp",
        resource: "https://books.example.com/api/openapi/mcp",
      }),
    });
    assert.equal(approveRes1.status, 200);
    const { redirectTo: redirectTo1 } = (await approveRes1.json()) as { redirectTo: string };
    const callbackUrl1 = new URL(redirectTo1);
    const code1 = callbackUrl1.searchParams.get("code") ?? "";
    assert.ok(code1);
    assert.equal(callbackUrl1.searchParams.get("state"), longState);

    // Wrong PKCE verifier -> 400 invalid_grant
    const wrongPkceRes = await app.request("/api/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: publicClient.client_id,
        code: code1,
        redirect_uri: loopbackDynamicRedirect,
        code_verifier: "wrong-verifier-000000000000000000000000000000000000000",
      }).toString(),
    });
    assert.equal(wrongPkceRes.status, 400);
    assert.equal(wrongPkceRes.headers.get("cache-control"), "no-store");
    assert.equal(wrongPkceRes.headers.get("pragma"), "no-cache");

    // Replaying code1 even with correct verifier MUST fail because code1 was already consumed/deleted
    const replayAfterFailRes = await app.request("/api/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: publicClient.client_id,
        code: code1,
        redirect_uri: loopbackDynamicRedirect,
        code_verifier: pkce1.verifier,
      }).toString(),
    });
    assert.equal(replayAfterFailRes.status, 400);

    // 6. Fresh authorization code -> successful token exchange
    const pkce2 = generatePkce();
    const approveRes2 = await app.request("/api/oauth/authorize", {
      method: "POST",
      headers: { ...proxyHeaders, Cookie: cookieHeader, "Content-Type": "application/json" },
      body: JSON.stringify({
        decision: "approve",
        client_id: publicClient.client_id,
        redirect_uri: "https://gemini.google.com/oauth/callback",
        response_type: "code",
        code_challenge: pkce2.challenge,
        code_challenge_method: "S256",
        state: longState,
        scope: "mcp",
        resource: "https://books.example.com/api/openapi/mcp",
      }),
    });
    assert.equal(approveRes2.status, 200);
    const { redirectTo: redirectTo2 } = (await approveRes2.json()) as { redirectTo: string };
    const code2 = new URL(redirectTo2).searchParams.get("code") ?? "";
    assert.ok(code2);

    const tokenRes = await app.request("/api/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: publicClient.client_id,
        code: code2,
        redirect_uri: "https://gemini.google.com/oauth/callback",
        code_verifier: pkce2.verifier,
        resource: "https://books.example.com/api/openapi/mcp",
      }).toString(),
    });
    assert.equal(tokenRes.status, 200);
    assert.equal(tokenRes.headers.get("cache-control"), "no-store");
    assert.equal(tokenRes.headers.get("pragma"), "no-cache");
    const tokens1 = (await tokenRes.json()) as {
      access_token: string;
      refresh_token: string;
      token_type: string;
      expires_in: number;
    };
    assert.equal(tokens1.token_type, "Bearer");
    assert.equal(tokens1.expires_in, 3600);
    assert.ok(tokens1.access_token);
    assert.ok(tokens1.refresh_token);

    // Replay code2 must fail
    const replayCode2Res = await app.request("/api/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: publicClient.client_id,
        code: code2,
        redirect_uri: "https://gemini.google.com/oauth/callback",
        code_verifier: pkce2.verifier,
      }).toString(),
    });
    assert.equal(replayCode2Res.status, 400);

    // 7. Call MCP initialize with OAuth Bearer token
    const mcpInitRes = await app.request("/api/openapi/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokens1.access_token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-03-26",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      }),
    });
    assert.equal(mcpInitRes.status, 200);
    const mcpInitBody = (await mcpInitRes.json()) as {
      result?: { serverInfo?: { name?: string } };
    };
    assert.equal(mcpInitBody.result?.serverInfo?.name, "learning-center");

    // Verify settings /api/settings/oauth-apps lists this authorized app with lastUsedAt set
    const appsRes = await app.request("/api/settings/oauth-apps", {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(appsRes.status, 200);
    const { apps } = (await appsRes.json()) as {
      apps: Array<{ clientId: string; clientName: string; lastUsedAt: string | null }>;
    };
    assert.equal(apps.length, 1);
    assert.equal(apps[0]!.clientName, "Google Gemini");
    assert.ok(apps[0]!.lastUsedAt);

    // 8. Refresh token rotation: old access_token and old refresh_token immediately invalidated
    const refreshRes = await app.request("/api/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "refresh_token",
        client_id: publicClient.client_id,
        refresh_token: tokens1.refresh_token,
      }),
    });
    assert.equal(refreshRes.status, 200);
    const tokens2 = (await refreshRes.json()) as {
      access_token: string;
      refresh_token: string;
    };
    assert.notEqual(tokens2.access_token, tokens1.access_token);
    assert.notEqual(tokens2.refresh_token, tokens1.refresh_token);

    // Old access token must be rejected
    const oldAccessRes = await app.request("/api/openapi/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokens1.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    });
    assert.equal(oldAccessRes.status, 401);

    // Old refresh token must be rejected
    const oldRefreshRes = await app.request("/api/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: publicClient.client_id,
        refresh_token: tokens1.refresh_token,
      }).toString(),
    });
    assert.equal(oldRefreshRes.status, 400);

    // New access token works
    const newAccessRes = await app.request("/api/openapi/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokens2.access_token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" }),
    });
    assert.equal(newAccessRes.status, 200);

    // 9. RFC 7009 Token revocation
    const revokeRes = await app.request("/api/oauth/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: tokens2.access_token }).toString(),
    });
    assert.equal(revokeRes.status, 200);

    const afterRevokeRes = await app.request("/api/openapi/mcp", {
      method: "POST",
      headers: { Authorization: `Bearer ${tokens2.access_token}` },
    });
    assert.equal(afterRevokeRes.status, 401);

    // 10. Confidential client with client_secret_basic (Authorization: Basic)
    const regConfRes = await app.request("/api/oauth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Confidential MCP Client",
        redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
        token_endpoint_auth_method: "client_secret_basic",
      }),
    });
    assert.equal(regConfRes.status, 201);
    const confClient = (await regConfRes.json()) as {
      client_id: string;
      client_secret: string;
    };
    assert.ok(confClient.client_secret);

    // Confirm DB does NOT store plaintext client_secret
    const storedClient = await prisma.oAuthClient.findUnique({
      where: { id: confClient.client_id },
    });
    assert.ok(storedClient?.clientSecretHash);
    assert.notEqual(storedClient?.clientSecretHash, confClient.client_secret);

    const pkce3 = generatePkce();
    const confApproveRes = await app.request("/api/oauth/authorize", {
      method: "POST",
      headers: { Cookie: cookieHeader, "Content-Type": "application/json" },
      body: JSON.stringify({
        decision: "approve",
        client_id: confClient.client_id,
        redirect_uri: "https://claude.ai/api/mcp/auth_callback",
        response_type: "code",
        code_challenge: pkce3.challenge,
        code_challenge_method: "S256",
        state: "conf-state",
      }),
    });
    assert.equal(confApproveRes.status, 200);
    const confCode = new URL(
      ((await confApproveRes.json()) as { redirectTo: string }).redirectTo,
    ).searchParams.get("code")!;

    // Wrong Basic secret -> 401 invalid_client
    const wrongBasicRes = await app.request("/api/oauth/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${confClient.client_id}:wrong-secret`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: confCode,
        redirect_uri: "https://claude.ai/api/mcp/auth_callback",
        code_verifier: pkce3.verifier,
      }).toString(),
    });
    assert.equal(wrongBasicRes.status, 401);

    // Valid Basic auth -> 200
    const validBasicRes = await app.request("/api/oauth/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${confClient.client_id}:${confClient.client_secret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: confCode,
        redirect_uri: "https://claude.ai/api/mcp/auth_callback",
        code_verifier: pkce3.verifier,
      }).toString(),
    });
    assert.equal(validBasicRes.status, 200);
    const confTokens = (await validBasicRes.json()) as { access_token: string };
    assert.ok(confTokens.access_token);

    // Revoke via settings API
    const revokeAppRes = await app.request(`/api/settings/oauth-apps/${confClient.client_id}`, {
      method: "DELETE",
      headers: { Cookie: cookieHeader },
    });
    assert.equal(revokeAppRes.status, 200);

    const afterSettingsRevokeRes = await app.request("/api/openapi/mcp", {
      method: "POST",
      headers: { Authorization: `Bearer ${confTokens.access_token}` },
    });
    assert.equal(afterSettingsRevokeRes.status, 401);

    await prisma.$disconnect();
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
