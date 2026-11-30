import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("Better Auth single-owner guard, Books CRUD, Highlights CRUD, and encrypted AI providers", async () => {
  const tempDir = mkdtempSync(path.join(tmpdir(), "lc-api-test-"));
  const dbPath = path.join(tempDir, "test-v2.db");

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

    // 1. Health endpoint is public
    const healthRes = await app.request("/api/health");
    assert.equal(healthRes.status, 200);

    // 2. Public sign-up is strictly forbidden (403)
    const signUpRes = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Attacker",
        email: "evil@test.local",
        password: "password1234",
      }),
    });
    assert.equal(signUpRes.status, 403);

    // 3. Unauthenticated /api/books returns 401
    const unauthRes = await app.request("/api/books");
    assert.equal(unauthRes.status, 401);

    // 4. Sign in with owner account
    const loginRes = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner@test.local",
        password: "test-strong-password-123",
      }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get("set-cookie");
    assert.ok(setCookie, "Expected Better Auth session cookie");
    const cookieHeader = setCookie.split(";")[0]!;

    // 5. Create demo book and read books list
    const demoRes = await app.request("/api/books/demo", {
      method: "POST",
      headers: { Cookie: cookieHeader },
    });
    assert.equal(demoRes.status, 201);
    const { book } = (await demoRes.json()) as { book: { id: string; title: string } };
    assert.ok(book.id);

    // 6. Create & list highlight
    const hlRes = await app.request(`/api/books/${book.id}/highlights`, {
      method: "POST",
      headers: { Cookie: cookieHeader, "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "测试高亮句子",
        cfi: "#demo-ch-1",
        chapter: "第一章",
        comment: "我的笔记",
      }),
    });
    assert.equal(hlRes.status, 201);

    const listHlRes = await app.request(`/api/books/${book.id}/highlights`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(listHlRes.status, 200);
    const { highlights } = (await listHlRes.json()) as { highlights: Array<{ comment: string }> };
    assert.equal(highlights.length, 1);
    assert.equal(highlights[0]!.comment, "我的笔记");

    // 7. Save AI provider and confirm plaintext API key is NEVER leaked back
    const aiRes = await app.request("/api/settings/ai-providers", {
      method: "POST",
      headers: { Cookie: cookieHeader, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "DeepSeek",
        baseUrl: "https://api.deepseek.com/v1",
        apiKey: "sk-super-secret-value-9999",
        models: ["deepseek-chat"],
      }),
    });
    assert.equal(aiRes.status, 201);
    const aiBodyText = await aiRes.text();
    assert.ok(!aiBodyText.includes("sk-super-secret-value-9999"), "Plaintext API key must never be returned");
    const parsedAi = JSON.parse(aiBodyText) as {
      provider: { hasApiKey: boolean; apiKeyMasked: string };
    };
    assert.equal(parsedAi.provider.hasApiKey, true);
    assert.equal(parsedAi.provider.apiKeyMasked, "••••••••9999");

    await prisma.$disconnect();
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
