import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_AI_PREFERENCES, DEFAULT_READER_PREFERENCES } from "@learning-center/shared";
import Database from "better-sqlite3";
import { encryptSecret } from "./crypto.js";
import { prisma } from "./db.js";
import { env } from "./env.js";
import { BACKUP_DIRECTORY, KNOWLEDGE_MAP_DIRECTORY } from "./lib/files.js";

const V1_MIGRATION_META_KEY = "v1_migration_completed_at";

interface V1MigrationSummary {
  skipped: boolean;
  reason?: string;
  books: number;
  trashedBooks: number;
  bookLists: number;
  highlights: number;
  readingSessions: number;
  discussions: number;
  chapterMindMaps: number;
  chatSessions: number;
  chatMessages: number;
  aiProviders: number;
  bookShares: number;
  bookResources: number;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function tableExists(db: Database.Database, tableName: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { name?: string } | undefined;
  return Boolean(row?.name);
}

async function readOptionalJson<T>(filePath: string): Promise<T | null> {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

/**
 * Seamlessly migrates an existing v1 `data/learning-center.db` + sidecar JSON files
 * into the v2 Prisma SQLite database. Completely idempotent and non-destructive:
 * backs up v1 DB first and never mutates v1 files.
 */
export async function migrateV1DataIfNeeded(
  ownerId: string,
  options?: { dataDir?: string; force?: boolean },
): Promise<V1MigrationSummary> {
  const dataDir = options?.dataDir ?? env.DATA_DIR;
  const v1DbPath = path.join(dataDir, "learning-center.db");

  const empty: V1MigrationSummary = {
    skipped: true,
    books: 0,
    trashedBooks: 0,
    bookLists: 0,
    highlights: 0,
    readingSessions: 0,
    discussions: 0,
    chapterMindMaps: 0,
    chatSessions: 0,
    chatMessages: 0,
    aiProviders: 0,
    bookShares: 0,
    bookResources: 0,
  };

  if (!options?.force) {
    const marker = await prisma.systemMeta.findUnique({ where: { key: V1_MIGRATION_META_KEY } });
    if (marker) {
      return { ...empty, reason: "already_migrated" };
    }
  }

  if (!existsSync(v1DbPath)) {
    return { ...empty, reason: "no_v1_database" };
  }

  // Backup v1 database via SQLite online backup API before reading
  await mkdir(BACKUP_DIRECTORY, { recursive: true, mode: 0o700 });
  const backupFile = path.join(BACKUP_DIRECTORY, `learning-center-v1-${Date.now()}.db`);

  const v1 = new Database(v1DbPath, { readonly: true });
  try {
    if (!tableExists(v1, "books") && !tableExists(v1, "key_values")) {
      return { ...empty, reason: "not_a_v1_database" };
    }

    await v1.backup(backupFile);

    const readAll = <T>(table: string): T[] => {
      if (!tableExists(v1, table)) return [];
      return v1.prepare(`SELECT * FROM "${table}"`).all() as T[];
    };

    const v1Books = readAll<Record<string, unknown>>("books");
    const v1Trashed = readAll<Record<string, unknown>>("trashed_books");
    const v1BookLists = readAll<Record<string, unknown>>("book_lists");
    const v1Highlights = readAll<Record<string, unknown>>("highlights");
    const v1ReadingSessions = readAll<Record<string, unknown>>("reading_sessions");
    const v1MindMaps = readAll<Record<string, unknown>>("chapter_mind_maps");
    const v1ChatSessions = readAll<Record<string, unknown>>("chat_sessions");
    const v1Chats = readAll<Record<string, unknown>>("chats");
    const v1OpenAiConfigs = readAll<Record<string, unknown>>("openai_configs");
    const v1KvRows = readAll<{ key: string; value: string }>("key_values");

    const kvMap = new Map<string, unknown>();
    for (const row of v1KvRows) {
      kvMap.set(row.key, safeJsonParse(row.value, row.value));
    }

    // Sidecar JSON files from v1
    const sharesFile = await readOptionalJson<{
      shares?: Array<{ bookId: string; token: string; createdAt?: number }>;
    }>(path.join(dataDir, "book-shares.json"));
    const cosFile = await readOptionalJson<{
      enabled?: boolean;
      bucket?: string;
      region?: string;
      secretId?: string;
      secretKey?: string;
      pathPrefix?: string;
      publicBaseUrl?: string;
      updatedAt?: number;
    }>(path.join(dataDir, "cos-images.json"));
    const openApiTokenFile = await readOptionalJson<{
      token?: string;
      tokenHash?: string;
      createdAt?: number;
    }>(path.join(dataDir, "openapi-token.json"));

    const summary: V1MigrationSummary = {
      skipped: false,
      books: 0,
      trashedBooks: 0,
      bookLists: 0,
      highlights: 0,
      readingSessions: 0,
      discussions: 0,
      chapterMindMaps: 0,
      chatSessions: 0,
      chatMessages: 0,
      aiProviders: 0,
      bookShares: 0,
      bookResources: 0,
    };

    const migratedBookIds = new Set<string>();
    const now = Date.now();

    await prisma.$transaction(async (tx) => {
      // 1. Active books
      for (const b of v1Books) {
        const id = String(b.id ?? "");
        if (!id) continue;
        migratedBookIds.add(id);
        await tx.book.upsert({
          where: { id },
          create: {
            id,
            ownerId,
            kind: String(b.kind ?? "epub"),
            title: String(b.title ?? ""),
            author: String(b.author ?? ""),
            fileName: String(b.file_name ?? ""),
            fileSize: Number(b.file_size ?? 0),
            coverDataUrl: typeof b.cover_data_url === "string" ? b.cover_data_url : null,
            createdAt: Number(b.created_at ?? now),
            updatedAt: Number(b.updated_at ?? now),
            pinnedAt: b.pinned_at != null ? Number(b.pinned_at) : null,
            archivedAt: b.archived_at != null ? Number(b.archived_at) : null,
            progress: Number(b.progress ?? 0),
            currentCfi: typeof b.current_cfi === "string" ? b.current_cfi : null,
            currentChapter: String(b.current_chapter ?? ""),
            currentPage: b.current_page != null ? Number(b.current_page) : null,
            totalPages: b.total_pages != null ? Number(b.total_pages) : null,
            locationUpdatedAt: b.location_updated_at != null ? Number(b.location_updated_at) : null,
            tocJson: typeof b.toc === "string" ? b.toc : JSON.stringify(b.toc ?? []),
            deletedAt: b.deleted_at != null ? Number(b.deleted_at) : null,
          },
          update: {},
        });
        summary.books += 1;
      }

      // 2. Trashed books
      for (const t of v1Trashed) {
        const bookData = safeJsonParse<Record<string, unknown>>(String(t.book ?? "{}"), {});
        const id = String(t.book_id ?? bookData.id ?? "");
        if (!id || migratedBookIds.has(id)) continue;
        migratedBookIds.add(id);
        const deletedAt = Number(t.deleted_at ?? now);
        await tx.book.upsert({
          where: { id },
          create: {
            id,
            ownerId,
            kind: String(bookData.kind ?? "epub"),
            title: String(bookData.title ?? ""),
            author: String(bookData.author ?? ""),
            fileName: String(bookData.fileName ?? ""),
            fileSize: Number(bookData.fileSize ?? 0),
            coverDataUrl: typeof bookData.coverDataUrl === "string" ? bookData.coverDataUrl : null,
            createdAt: Number(bookData.createdAt ?? now),
            updatedAt: Number(bookData.updatedAt ?? now),
            pinnedAt: bookData.pinnedAt != null ? Number(bookData.pinnedAt) : null,
            archivedAt: bookData.archivedAt != null ? Number(bookData.archivedAt) : null,
            progress: Number(bookData.progress ?? 0),
            currentCfi: typeof bookData.currentCfi === "string" ? bookData.currentCfi : null,
            currentChapter: String(bookData.currentChapter ?? ""),
            currentPage: bookData.currentPage != null ? Number(bookData.currentPage) : null,
            totalPages: bookData.totalPages != null ? Number(bookData.totalPages) : null,
            locationUpdatedAt:
              bookData.locationUpdatedAt != null ? Number(bookData.locationUpdatedAt) : null,
            tocJson: JSON.stringify(bookData.toc ?? []),
            deletedAt,
            trashedMetaJson:
              typeof t.book_list_positions === "string"
                ? t.book_list_positions
                : JSON.stringify(t.book_list_positions ?? []),
          },
          update: {},
        });
        summary.trashedBooks += 1;
      }

      // 3. Book lists + items
      for (const list of v1BookLists) {
        const id = String(list.id ?? "");
        if (!id) continue;
        await tx.bookList.upsert({
          where: { id },
          create: {
            id,
            ownerId,
            name: String(list.name ?? "未命名书单"),
            note: String(list.note ?? ""),
            createdAt: Number(list.created_at ?? now),
            updatedAt: Number(list.updated_at ?? now),
          },
          update: {},
        });
        const bookIds = safeJsonParse<string[]>(String(list.book_ids ?? "[]"), []);
        let pos = 0;
        for (const bookId of bookIds) {
          if (!migratedBookIds.has(bookId)) continue;
          await tx.bookListItem.upsert({
            where: { bookListId_bookId: { bookListId: id, bookId } },
            create: { bookListId: id, bookId, position: pos },
            update: { position: pos },
          });
          pos += 1;
        }
        summary.bookLists += 1;
      }

      // 4. Highlights (includes highlights, comments, terms)
      for (const h of v1Highlights) {
        const id = String(h.id ?? "");
        const bookId = String(h.book_id ?? "");
        if (!id || !migratedBookIds.has(bookId)) continue;
        await tx.highlight.upsert({
          where: { id },
          create: {
            id,
            bookId,
            kind: typeof h.kind === "string" && h.kind ? h.kind : "highlight",
            definition: typeof h.definition === "string" ? h.definition : null,
            text: String(h.text ?? ""),
            cfi: String(h.cfi ?? ""),
            chapter: String(h.chapter ?? ""),
            page: h.page != null ? Number(h.page) : null,
            comment: typeof h.comment === "string" ? h.comment : null,
            commentUpdatedAt: h.comment_updated_at != null ? Number(h.comment_updated_at) : null,
            createdAt: Number(h.created_at ?? now),
            updatedAt: Number(h.updated_at ?? h.created_at ?? now),
          },
          update: {},
        });
        summary.highlights += 1;
      }

      // 5. Reading sessions
      for (const s of v1ReadingSessions) {
        const id = String(s.id ?? "");
        const bookId = String(s.book_id ?? "");
        if (!id || !migratedBookIds.has(bookId)) continue;
        await tx.readingSession.upsert({
          where: { id },
          create: {
            id,
            bookId,
            startedAt: Number(s.started_at ?? 0),
            endedAt: Number(s.ended_at ?? 0),
            durationMs: Number(s.duration_ms ?? 0),
          },
          update: {},
        });
        summary.readingSessions += 1;
      }

      // 6. Discussions (stored in v1 key_values)
      const v1Discussions = Array.isArray(kvMap.get("discussions"))
        ? (kvMap.get("discussions") as Array<Record<string, unknown>>)
        : [];
      for (const d of v1Discussions) {
        const id = String(d.id ?? "");
        const bookId = String(d.bookId ?? "");
        if (!id || !migratedBookIds.has(bookId)) continue;
        await tx.discussion.upsert({
          where: { id },
          create: {
            id,
            bookId,
            question: String(d.question ?? ""),
            content: String(d.content ?? ""),
            sourceJson: JSON.stringify(d.source ?? {}),
            conversationId: typeof d.conversationId === "string" ? d.conversationId : null,
            createdAt: Number(d.createdAt ?? now),
            updatedAt: Number(d.updatedAt ?? now),
            deletedAt: d.deletedAt != null ? Number(d.deletedAt) : null,
          },
          update: {},
        });
        summary.discussions += 1;
      }

      // 7. Chapter mind maps
      for (const m of v1MindMaps) {
        const id = String(m.id ?? "");
        const bookId = String(m.book_id ?? "");
        if (!id || !migratedBookIds.has(bookId)) continue;
        await tx.chapterMindMap.upsert({
          where: { id },
          create: {
            id,
            bookId,
            version: Number(m.version ?? 1),
            revision: Number(m.revision ?? 1),
            chapterId: String(m.chapter_id ?? ""),
            chapterTitle: String(m.chapter_title ?? ""),
            nodesJson: typeof m.nodes === "string" ? m.nodes : JSON.stringify(m.nodes ?? []),
            model: String(m.model ?? ""),
            generatedAt: Number(m.generated_at ?? now),
            updatedAt: Number(m.updated_at ?? now),
          },
          update: {},
        });
        summary.chapterMindMaps += 1;
      }

      // 8. Chat sessions + messages
      const migratedSessionIds = new Set<string>();
      for (const cs of v1ChatSessions) {
        const id = String(cs.id ?? "");
        const bookId = String(cs.book_id ?? "");
        if (!id || !migratedBookIds.has(bookId)) continue;
        migratedSessionIds.add(id);
        const rawProvider = typeof cs.provider === "string" ? cs.provider : null;
        const providerId = rawProvider?.startsWith("api:") ? rawProvider.slice(4) : rawProvider;
        await tx.chatSession.upsert({
          where: { id },
          create: {
            id,
            bookId,
            title: String(cs.title ?? "新对话"),
            providerId,
            model: typeof cs.model === "string" ? cs.model : null,
            reasoningEffort:
              typeof cs.reasoning_effort === "string" ? cs.reasoning_effort : null,
            createdAt: Number(cs.created_at ?? now),
            updatedAt: Number(cs.updated_at ?? now),
          },
          update: {},
        });
        summary.chatSessions += 1;
      }

      for (const msg of v1Chats) {
        const id = String(msg.id ?? "");
        const bookId = String(msg.book_id ?? "");
        const conversationId = String(msg.conversation_id ?? "");
        if (!id || !migratedBookIds.has(bookId) || !migratedSessionIds.has(conversationId)) continue;
        await tx.chatMessage.upsert({
          where: { id },
          create: {
            id,
            bookId,
            conversationId,
            role: String(msg.role ?? "user"),
            content: String(msg.content ?? ""),
            dialogueContentJson:
              typeof msg.dialogue_content === "string"
                ? msg.dialogue_content
                : msg.dialogue_content != null
                  ? JSON.stringify(msg.dialogue_content)
                  : null,
            readAt: msg.read_at != null ? Number(msg.read_at) : null,
            quoteJson:
              typeof msg.quote === "string"
                ? msg.quote
                : msg.quote != null
                  ? JSON.stringify(msg.quote)
                  : null,
            createdAt: Number(msg.created_at ?? now),
          },
          update: {},
        });
        summary.chatMessages += 1;
      }

      // 9. AI provider configs (skip legacy OAuth providers since OAuth is retired)
      for (const cfg of v1OpenAiConfigs) {
        if (cfg.oauth_provider) continue;
        const id = String(cfg.id ?? "");
        if (!id) continue;
        const rawKey = String(cfg.api_key ?? "");
        await tx.aiProviderConfig.upsert({
          where: { id },
          create: {
            id,
            ownerId,
            name: String(cfg.name ?? "OpenAI Compatible"),
            baseUrl: String(cfg.base_url ?? ""),
            apiKeyEnc: rawKey ? encryptSecret(rawKey, "ai-provider") : "",
            modelsJson: typeof cfg.models === "string" ? cfg.models : JSON.stringify(cfg.models ?? []),
            createdAt: Number(cfg.created_at ?? now),
            updatedAt: Number(cfg.updated_at ?? now),
          },
          update: {},
        });
        summary.aiProviders += 1;
      }

      // 10. Preferences & Web Search config
      const rawTheme = kvMap.get("themeMode");
      const themeMode = rawTheme === "light" || rawTheme === "dark" ? rawTheme : "system";
      const rawReaderPrefs = kvMap.get("readerPreferences");
      const mergedReaderPrefs = {
        ...DEFAULT_READER_PREFERENCES,
        ...(rawReaderPrefs && typeof rawReaderPrefs === "object" ? rawReaderPrefs : {}),
      };
      const rawAiPrefs = kvMap.get("aiPreferences") as Record<string, unknown> | undefined;
      const rawProviderPref = typeof rawAiPrefs?.provider === "string" ? rawAiPrefs.provider : null;
      const mergedAiPrefs = {
        ...DEFAULT_AI_PREFERENCES,
        ...(rawAiPrefs && typeof rawAiPrefs === "object"
          ? {
              providerId: rawProviderPref?.startsWith("api:")
                ? rawProviderPref.slice(4)
                : rawProviderPref,
              model: typeof rawAiPrefs.model === "string" ? rawAiPrefs.model : "",
              reasoningEffort:
                typeof rawAiPrefs.reasoningEffort === "string"
                  ? rawAiPrefs.reasoningEffort
                  : "auto",
              assistantPrompt:
                typeof rawAiPrefs.assistantPrompt === "string" ? rawAiPrefs.assistantPrompt : "",
              autoHideReasoning: Boolean(rawAiPrefs.autoHideReasoning),
              hiddenPromptTemplateIds: Array.isArray(rawAiPrefs.hiddenPromptTemplateIds)
                ? rawAiPrefs.hiddenPromptTemplateIds
                : [],
            }
          : {}),
      };

      await tx.userPreference.upsert({
        where: { ownerId },
        create: {
          ownerId,
          themeMode,
          readerPreferencesJson: JSON.stringify(mergedReaderPrefs),
          aiPreferencesJson: JSON.stringify(mergedAiPrefs),
          updatedAt: now,
        },
        update: {
          themeMode,
          readerPreferencesJson: JSON.stringify(mergedReaderPrefs),
          aiPreferencesJson: JSON.stringify(mergedAiPrefs),
          updatedAt: now,
        },
      });

      const rawWebSearch = kvMap.get("webSearchConfig") as { apiKey?: string } | undefined;
      if (rawWebSearch?.apiKey) {
        await tx.webSearchConfig.upsert({
          where: { ownerId },
          create: {
            ownerId,
            provider: "jina",
            apiKeyEnc: encryptSecret(rawWebSearch.apiKey, "web-search"),
            updatedAt: now,
          },
          update: {
            apiKeyEnc: encryptSecret(rawWebSearch.apiKey, "web-search"),
            updatedAt: now,
          },
        });
      }

      // 11. Book shares from book-shares.json
      if (sharesFile?.shares && Array.isArray(sharesFile.shares)) {
        for (const share of sharesFile.shares) {
          if (!share.bookId || !share.token || !migratedBookIds.has(share.bookId)) continue;
          await tx.bookShare.upsert({
            where: { bookId: share.bookId },
            create: {
              bookId: share.bookId,
              token: share.token,
              createdAt: Number(share.createdAt ?? now),
            },
            update: {},
          });
          summary.bookShares += 1;
        }
      }

      // 12. COS image hosting config from cos-images.json
      if (cosFile && (cosFile.bucket || cosFile.secretId)) {
        await tx.cosStorageConfig.upsert({
          where: { ownerId },
          create: {
            ownerId,
            enabled: cosFile.enabled ? 1 : 0,
            bucket: String(cosFile.bucket ?? ""),
            region: String(cosFile.region ?? ""),
            secretId: String(cosFile.secretId ?? ""),
            secretKeyEnc: cosFile.secretKey ? encryptSecret(cosFile.secretKey, "cos-storage") : "",
            pathPrefix: String(cosFile.pathPrefix ?? "learning-center/images"),
            publicBaseUrl: String(cosFile.publicBaseUrl ?? ""),
            updatedAt: Number(cosFile.updatedAt ?? now),
          },
          update: {},
        });
      }

      // 13. OpenAPI token migration
      if (openApiTokenFile?.token) {
        const tokenHash = createHash("sha256").update(openApiTokenFile.token, "utf8").digest("hex");
        const prefix =
          openApiTokenFile.token.length > 10
            ? `${openApiTokenFile.token.slice(0, 8)}…${openApiTokenFile.token.slice(-4)}`
            : "v1-token";
        await tx.mcpToken.upsert({
          where: { tokenHash },
          create: {
            id: randomUUID(),
            ownerId,
            name: "Migrated v1 OpenAPI Token",
            tokenPrefix: prefix,
            tokenHash,
            createdAt: Number(openApiTokenFile.createdAt ?? now),
          },
          update: {},
        });
      }

      // 14. Saved book resources from knowledge-maps/*/resources.json
      if (existsSync(KNOWLEDGE_MAP_DIRECTORY)) {
        const dirs = await readdir(KNOWLEDGE_MAP_DIRECTORY, { withFileTypes: true }).catch(() => []);
        for (const dir of dirs) {
          if (!dir.isDirectory()) continue;
          const decodedBookId = decodeURIComponent(dir.name.replaceAll("%2E", "."));
          if (!migratedBookIds.has(decodedBookId)) continue;
          const manifest = await readOptionalJson<{
            resources?: Array<{ imageId: string; title: string; savedAt: number }>;
          }>(path.join(KNOWLEDGE_MAP_DIRECTORY, dir.name, "resources.json"));
          for (const res of manifest?.resources ?? []) {
            if (!res.imageId) continue;
            await tx.bookResource.upsert({
              where: { bookId_imageId: { bookId: decodedBookId, imageId: res.imageId } },
              create: {
                id: randomUUID(),
                bookId: decodedBookId,
                imageId: res.imageId,
                title: res.title || "已保存图片",
                savedAt: Number(res.savedAt ?? now),
              },
              update: {},
            });
            summary.bookResources += 1;
          }
        }
      }

      await tx.systemMeta.upsert({
        where: { key: V1_MIGRATION_META_KEY },
        create: { key: V1_MIGRATION_META_KEY, value: new Date(now).toISOString() },
        update: { value: new Date(now).toISOString() },
      });
    });

    console.log(
      `[migrate-v1] Migrated v1 data (backup: ${backupFile}):`,
      JSON.stringify(summary),
    );
    return summary;
  } finally {
    v1.close();
  }
}
