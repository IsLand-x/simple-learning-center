import { randomUUID } from "node:crypto";
import { zValidator } from "@hono/zod-validator";
import {
  DEFAULT_AI_PREFERENCES,
  DEFAULT_READER_PREFERENCES,
  saveAiProviderInputSchema,
  saveCosStorageConfigInputSchema,
  saveWebSearchConfigInputSchema,
  updateUserPreferencesInputSchema,
} from "@learning-center/shared";
import { Hono } from "hono";
import { z } from "zod";
import { decryptSecret, encryptSecret, maskSecret } from "../crypto.js";
import { prisma } from "../db.js";
import { statusError } from "../lib/errors.js";
import { createMcpToken, listMcpTokens, revokeMcpToken } from "../mcp-tokens.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";
import { listAuthorizedOAuthApps, revokeAuthorizedOAuthApp } from "../services/oauth.js";

export const settingsRoutes = new Hono<AppEnv>();

settingsRoutes.use("*", requireAuth);

function serializeProvider(row: {
  id: string;
  name: string;
  baseUrl: string;
  apiKeyEnc: string;
  modelsJson: string;
  createdAt: number;
  updatedAt: number;
}) {
  const plainKey = decryptSecret(row.apiKeyEnc, "ai-provider");
  let models: string[] = [];
  try {
    const parsed = JSON.parse(row.modelsJson);
    if (Array.isArray(parsed)) models = parsed as string[];
  } catch {
    models = [];
  }
  return {
    id: row.id,
    name: row.name,
    baseUrl: row.baseUrl,
    hasApiKey: Boolean(plainKey),
    apiKeyMasked: maskSecret(plainKey),
    models,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// User preferences
settingsRoutes.get("/preferences", async (c) => {
  const ownerId = c.get("ownerId");
  const row = await prisma.userPreference.findUnique({ where: { ownerId } });
  const readerPreferences = {
    ...DEFAULT_READER_PREFERENCES,
    ...(row?.readerPreferencesJson ? JSON.parse(row.readerPreferencesJson) : {}),
  };
  const aiPreferences = {
    ...DEFAULT_AI_PREFERENCES,
    ...(row?.aiPreferencesJson ? JSON.parse(row.aiPreferencesJson) : {}),
  };
  const themeMode =
    row?.themeMode === "light" || row?.themeMode === "dark" || row?.themeMode === "system"
      ? row.themeMode
      : "system";

  return c.json({
    preferences: { themeMode, readerPreferences, aiPreferences },
  });
});

settingsRoutes.patch(
  "/preferences",
  zValidator("json", updateUserPreferencesInputSchema),
  async (c) => {
    const ownerId = c.get("ownerId");
    const input = c.req.valid("json");
    const existing = await prisma.userPreference.findUnique({ where: { ownerId } });

    const currentReader = {
      ...DEFAULT_READER_PREFERENCES,
      ...(existing?.readerPreferencesJson ? JSON.parse(existing.readerPreferencesJson) : {}),
    };
    const currentAi = {
      ...DEFAULT_AI_PREFERENCES,
      ...(existing?.aiPreferencesJson ? JSON.parse(existing.aiPreferencesJson) : {}),
    };

    const nextTheme = input.themeMode ?? existing?.themeMode ?? "system";
    const nextReader = input.readerPreferences
      ? {
          ...currentReader,
          ...input.readerPreferences,
          customStyle: input.readerPreferences.customStyle
            ? { ...currentReader.customStyle, ...input.readerPreferences.customStyle }
            : currentReader.customStyle,
        }
      : currentReader;
    const nextAi = input.aiPreferences ? { ...currentAi, ...input.aiPreferences } : currentAi;

    const now = Date.now();
    await prisma.userPreference.upsert({
      where: { ownerId },
      create: {
        ownerId,
        themeMode: nextTheme,
        readerPreferencesJson: JSON.stringify(nextReader),
        aiPreferencesJson: JSON.stringify(nextAi),
        updatedAt: now,
      },
      update: {
        themeMode: nextTheme,
        readerPreferencesJson: JSON.stringify(nextReader),
        aiPreferencesJson: JSON.stringify(nextAi),
        updatedAt: now,
      },
    });

    return c.json({
      preferences: {
        themeMode: nextTheme,
        readerPreferences: nextReader,
        aiPreferences: nextAi,
      },
    });
  },
);

// AI Provider Configs
settingsRoutes.get("/ai-providers", async (c) => {
  const ownerId = c.get("ownerId");
  const rows = await prisma.aiProviderConfig.findMany({
    where: { ownerId },
    orderBy: { createdAt: "asc" },
  });
  return c.json({ providers: rows.map(serializeProvider) });
});

settingsRoutes.post(
  "/ai-providers",
  zValidator("json", saveAiProviderInputSchema),
  async (c) => {
    const ownerId = c.get("ownerId");
    const input = c.req.valid("json");
    const now = Date.now();
    const id = input.id || randomUUID();

    const created = await prisma.aiProviderConfig.create({
      data: {
        id,
        ownerId,
        name: input.name,
        baseUrl: input.baseUrl,
        apiKeyEnc: input.apiKey ? encryptSecret(input.apiKey, "ai-provider") : "",
        modelsJson: JSON.stringify([...new Set(input.models)]),
        createdAt: now,
        updatedAt: now,
      },
    });
    return c.json({ provider: serializeProvider(created) }, 201);
  },
);

settingsRoutes.put(
  "/ai-providers/:id",
  zValidator("json", saveAiProviderInputSchema),
  async (c) => {
    const ownerId = c.get("ownerId");
    const id = c.req.param("id");
    const input = c.req.valid("json");
    const existing = await prisma.aiProviderConfig.findFirst({ where: { id, ownerId } });
    if (!existing) throw statusError(404, "模型供应商不存在");

    const updated = await prisma.aiProviderConfig.update({
      where: { id },
      data: {
        name: input.name,
        baseUrl: input.baseUrl,
        ...(input.apiKey !== undefined && input.apiKey !== ""
          ? { apiKeyEnc: encryptSecret(input.apiKey, "ai-provider") }
          : {}),
        modelsJson: JSON.stringify([...new Set(input.models)]),
        updatedAt: Date.now(),
      },
    });
    return c.json({ provider: serializeProvider(updated) });
  },
);

settingsRoutes.delete("/ai-providers/:id", async (c) => {
  const ownerId = c.get("ownerId");
  const id = c.req.param("id");
  await prisma.aiProviderConfig.deleteMany({ where: { id, ownerId } });
  return c.json({ deleted: true, id });
});

// Web Search (Jina)
settingsRoutes.get("/web-search", async (c) => {
  const ownerId = c.get("ownerId");
  const row = await prisma.webSearchConfig.findUnique({ where: { ownerId } });
  const plainKey = decryptSecret(row?.apiKeyEnc, "web-search");
  return c.json({
    config: {
      provider: "jina" as const,
      hasApiKey: Boolean(plainKey),
      apiKeyMasked: maskSecret(plainKey),
      updatedAt: row?.updatedAt ?? null,
    },
  });
});

settingsRoutes.put(
  "/web-search",
  zValidator("json", saveWebSearchConfigInputSchema),
  async (c) => {
    const ownerId = c.get("ownerId");
    const input = c.req.valid("json");
    const now = Date.now();
    const encrypted = input.apiKey ? encryptSecret(input.apiKey, "web-search") : "";
    await prisma.webSearchConfig.upsert({
      where: { ownerId },
      create: { ownerId, provider: "jina", apiKeyEnc: encrypted, updatedAt: now },
      update: { apiKeyEnc: encrypted, updatedAt: now },
    });
    return c.json({
      config: {
        provider: "jina" as const,
        hasApiKey: Boolean(input.apiKey),
        apiKeyMasked: maskSecret(input.apiKey),
        updatedAt: now,
      },
    });
  },
);

// COS Image Hosting Storage
settingsRoutes.get("/storage/cos", async (c) => {
  const ownerId = c.get("ownerId");
  const row = await prisma.cosStorageConfig.findUnique({ where: { ownerId } });
  const plainSecret = decryptSecret(row?.secretKeyEnc, "cos-storage");
  return c.json({
    config: {
      enabled: Boolean(row?.enabled),
      bucket: row?.bucket ?? "",
      region: row?.region ?? "",
      secretId: row?.secretId ?? "",
      hasSecretKey: Boolean(plainSecret),
      secretKeyMasked: maskSecret(plainSecret),
      pathPrefix: row?.pathPrefix ?? "learning-center/images",
      publicBaseUrl: row?.publicBaseUrl ?? "",
      updatedAt: row?.updatedAt ?? null,
    },
  });
});

settingsRoutes.put(
  "/storage/cos",
  zValidator("json", saveCosStorageConfigInputSchema),
  async (c) => {
    const ownerId = c.get("ownerId");
    const input = c.req.valid("json");
    const existing = await prisma.cosStorageConfig.findUnique({ where: { ownerId } });
    const secretKeyEnc =
      input.secretKey && input.secretKey.length > 0
        ? encryptSecret(input.secretKey, "cos-storage")
        : (existing?.secretKeyEnc ?? "");
    const now = Date.now();
    const row = await prisma.cosStorageConfig.upsert({
      where: { ownerId },
      create: {
        ownerId,
        enabled: input.enabled ? 1 : 0,
        bucket: input.bucket,
        region: input.region,
        secretId: input.secretId,
        secretKeyEnc,
        pathPrefix: input.pathPrefix,
        publicBaseUrl: input.publicBaseUrl,
        updatedAt: now,
      },
      update: {
        enabled: input.enabled ? 1 : 0,
        bucket: input.bucket,
        region: input.region,
        secretId: input.secretId,
        secretKeyEnc,
        pathPrefix: input.pathPrefix,
        publicBaseUrl: input.publicBaseUrl,
        updatedAt: now,
      },
    });
    const plainSecret = decryptSecret(row.secretKeyEnc, "cos-storage");
    return c.json({
      config: {
        enabled: Boolean(row.enabled),
        bucket: row.bucket,
        region: row.region,
        secretId: row.secretId,
        hasSecretKey: Boolean(plainSecret),
        secretKeyMasked: maskSecret(plainSecret),
        pathPrefix: row.pathPrefix,
        publicBaseUrl: row.publicBaseUrl,
        updatedAt: row.updatedAt,
      },
    });
  },
);

// MCP / OpenAPI Tokens
settingsRoutes.get("/mcp-tokens", async (c) => {
  const ownerId = c.get("ownerId");
  return c.json({ tokens: await listMcpTokens(ownerId) });
});

settingsRoutes.post(
  "/mcp-tokens",
  zValidator("json", z.object({ name: z.string().trim().min(1).max(60) })),
  async (c) => {
    const ownerId = c.get("ownerId");
    const { name } = c.req.valid("json");
    return c.json(await createMcpToken(ownerId, name), 201);
  },
);

settingsRoutes.delete("/mcp-tokens/:id", async (c) => {
  const ownerId = c.get("ownerId");
  const deleted = await revokeMcpToken(ownerId, c.req.param("id"));
  return c.json({ deleted });
});

// Authorized OAuth 2.1 MCP Clients
settingsRoutes.get("/oauth-apps", async (c) => {
  const ownerId = c.get("ownerId");
  return c.json({ apps: await listAuthorizedOAuthApps(ownerId) });
});

settingsRoutes.delete("/oauth-apps/:clientId", async (c) => {
  const ownerId = c.get("ownerId");
  const revoked = await revokeAuthorizedOAuthApp(ownerId, c.req.param("clientId"));
  return c.json({ revoked });
});
