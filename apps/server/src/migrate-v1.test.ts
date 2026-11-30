import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";

test("migrateV1DataIfNeeded migrates v1 SQLite tables and sidecar JSONs idempotently", async () => {
  const tempDir = mkdtempSync(path.join(tmpdir(), "lc-v1-mig-"));
  const v2DbPath = path.join(tempDir, "learning-center-v2.db");
  const v1DbPath = path.join(tempDir, "learning-center.db");

  try {
    // 1. Create a realistic v1 SQLite DB
    const v1 = new Database(v1DbPath);
    v1.exec(`
      CREATE TABLE books (
        id TEXT PRIMARY KEY, kind TEXT, title TEXT, author TEXT, file_name TEXT,
        file_size INTEGER, cover_data_url TEXT, created_at INTEGER, updated_at INTEGER,
        pinned_at INTEGER, archived_at INTEGER, archive_updated_at INTEGER,
        progress REAL, current_cfi TEXT, current_chapter TEXT, current_page INTEGER,
        total_pages INTEGER, location_updated_at INTEGER, toc TEXT, extensions TEXT, deleted_at INTEGER
      );
      CREATE TABLE book_lists (
        id TEXT PRIMARY KEY, name TEXT, note TEXT, book_ids TEXT, created_at INTEGER, updated_at INTEGER
      );
      CREATE TABLE trashed_books (
        book_id TEXT PRIMARY KEY, book TEXT, deleted_at INTEGER, book_list_positions TEXT
      );
      CREATE TABLE highlights (
        id TEXT PRIMARY KEY, book_id TEXT, kind TEXT, definition TEXT, text TEXT,
        cfi TEXT, chapter TEXT, page INTEGER, comment TEXT, comment_updated_at INTEGER,
        created_at INTEGER, updated_at INTEGER
      );
      CREATE TABLE reading_sessions (
        id TEXT PRIMARY KEY, book_id TEXT, started_at INTEGER, ended_at INTEGER, duration_ms INTEGER
      );
      CREATE TABLE chapter_mind_maps (
        id TEXT PRIMARY KEY, version INTEGER, revision INTEGER, book_id TEXT, chapter_id TEXT,
        chapter_title TEXT, nodes TEXT, model TEXT, generated_at INTEGER, updated_at INTEGER
      );
      CREATE TABLE chat_sessions (
        id TEXT PRIMARY KEY, book_id TEXT, title TEXT, provider TEXT, model TEXT,
        reasoning_effort TEXT, created_at INTEGER, updated_at INTEGER
      );
      CREATE TABLE chats (
        id TEXT PRIMARY KEY, book_id TEXT, conversation_id TEXT, role TEXT, content TEXT,
        dialogue_content TEXT, read_at INTEGER, quote TEXT, created_at INTEGER
      );
      CREATE TABLE openai_configs (
        id TEXT PRIMARY KEY, name TEXT, base_url TEXT, api_key TEXT, models TEXT,
        oauth_provider TEXT, created_at INTEGER, updated_at INTEGER
      );
      CREATE TABLE key_values (key TEXT PRIMARY KEY, value TEXT);
    `);

    v1.prepare(
      `INSERT INTO books VALUES ('b1','epub','测试书籍','作者A','test.epub',1024,NULL,1000,2000,NULL,NULL,NULL,42.5,'epubcfi(/6/2)','第一章',3,10,2000,'[{"id":"c1","href":"ch1.xhtml","label":"第一章"}]',NULL,NULL)`,
    ).run();
    v1.prepare(
      `INSERT INTO book_lists VALUES ('l1','精读书单','说明','["b1"]',1000,2000)`,
    ).run();
    v1.prepare(
      `INSERT INTO highlights VALUES ('h1','b1','highlight',NULL,'核心原文','epubcfi(/6/2!/4)','第一章',3,'很棒的观点',2500,1500,2500)`,
    ).run();
    v1.prepare(
      `INSERT INTO reading_sessions VALUES ('rs1','b1',1000,61000,60000)`,
    ).run();
    v1.prepare(
      `INSERT INTO chat_sessions VALUES ('cs1','b1','第一章疑问','api:p1','gpt-4o','medium',1000,2000)`,
    ).run();
    v1.prepare(
      `INSERT INTO chats VALUES ('m1','b1','cs1','user','这章讲了什么？',NULL,1000,NULL,1000)`,
    ).run();
    v1.prepare(
      `INSERT INTO openai_configs VALUES ('p1','OpenAI','https://api.openai.com/v1','sk-plain-secret','["gpt-4o"]',NULL,1000,2000)`,
    ).run();
    v1.prepare(
      `INSERT INTO openai_configs VALUES ('p-oauth','Codex','https://codex','tok','["gpt-5"]','openai-codex',1000,2000)`,
    ).run();
    v1.prepare(`INSERT INTO key_values VALUES ('themeMode', '"dark"')`).run();
    v1.prepare(
      `INSERT INTO key_values VALUES ('webSearchConfig', '{"provider":"jina","apiKey":"jina_secret_key"}')`,
    ).run();
    v1.prepare(
      `INSERT INTO key_values VALUES ('discussions', ?)`,
    ).run(
      JSON.stringify([
        {
          id: "d1",
          bookId: "b1",
          question: "核心问题",
          content: "## 答案\n\n测试内容",
          source: { passageId: "", chapter: "第一章", href: "", quote: "" },
          createdAt: 1000,
          updatedAt: 2000,
        },
      ]),
    );
    v1.close();

    writeFileSync(
      path.join(tempDir, "book-shares.json"),
      JSON.stringify({ shares: [{ bookId: "b1", token: "share-tok-1", createdAt: 1500 }] }),
    );
    writeFileSync(
      path.join(tempDir, "openapi-token.json"),
      JSON.stringify({ token: "lc_legacy_token_123456", createdAt: 1500 }),
    );

    // 2. Point env to temp v2 DB and push schema
    process.env.DATABASE_URL = `file:${v2DbPath}`;
    process.env.DATA_DIR = tempDir;

    const { execFileSync } = await import("node:child_process");
    execFileSync("pnpm", ["exec", "prisma", "db", "push"], {
      cwd: path.resolve(import.meta.dirname, ".."),
      env: process.env,
      stdio: "pipe",
    });

    const { decryptSecret } = await import("./crypto.js");
    const { initDatabase, prisma } = await import("./db.js");
    const { bootstrapOwner } = await import("./auth.js");
    const { migrateV1DataIfNeeded } = await import("./migrate-v1.js");

    await initDatabase();
    const ownerId = await bootstrapOwner();

    const first = await migrateV1DataIfNeeded(ownerId, { dataDir: tempDir });
    assert.equal(first.skipped, false);
    assert.equal(first.books, 1);
    assert.equal(first.bookLists, 1);
    assert.equal(first.highlights, 1);
    assert.equal(first.readingSessions, 1);
    assert.equal(first.discussions, 1);
    assert.equal(first.chatSessions, 1);
    assert.equal(first.chatMessages, 1);
    assert.equal(first.aiProviders, 1); // OAuth provider skipped
    assert.equal(first.bookShares, 1);

    // Verify API key is encrypted at rest and decrypts cleanly
    const provider = await prisma.aiProviderConfig.findUniqueOrThrow({ where: { id: "p1" } });
    assert.notEqual(provider.apiKeyEnc, "sk-plain-secret");
    assert.equal(decryptSecret(provider.apiKeyEnc, "ai-provider"), "sk-plain-secret");

    // Verify idempotency on second run
    const second = await migrateV1DataIfNeeded(ownerId, { dataDir: tempDir });
    assert.equal(second.skipped, true);
    assert.equal(second.reason, "already_migrated");

    await prisma.$disconnect();
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
