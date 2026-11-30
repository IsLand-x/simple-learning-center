import { z } from "zod";
import { aiPreferencesSchema, DEFAULT_AI_PREFERENCES } from "./ai.js";
import { DEFAULT_READER_PREFERENCES, readerPreferencesSchema } from "./reading.js";

export const themeModeSchema = z.enum(["light", "dark", "system"]);
export type ThemeMode = z.infer<typeof themeModeSchema>;

export const webSearchConfigViewSchema = z.object({
  provider: z.literal("jina"),
  hasApiKey: z.boolean(),
  apiKeyMasked: z.string().nullable(),
  updatedAt: z.number().nullable(),
});
export type WebSearchConfigView = z.infer<typeof webSearchConfigViewSchema>;

export const saveWebSearchConfigInputSchema = z.object({
  provider: z.literal("jina").default("jina"),
  apiKey: z.string().trim().max(4096),
});
export type SaveWebSearchConfigInput = z.infer<typeof saveWebSearchConfigInputSchema>;

export const cosStorageConfigViewSchema = z.object({
  enabled: z.boolean(),
  bucket: z.string(),
  region: z.string(),
  secretId: z.string(),
  hasSecretKey: z.boolean(),
  secretKeyMasked: z.string().nullable(),
  pathPrefix: z.string(),
  publicBaseUrl: z.string(),
  updatedAt: z.number().nullable(),
});
export type CosStorageConfigView = z.infer<typeof cosStorageConfigViewSchema>;

export const saveCosStorageConfigInputSchema = z.object({
  enabled: z.boolean(),
  bucket: z.string().trim().max(200),
  region: z.string().trim().max(100),
  secretId: z.string().trim().max(256),
  secretKey: z.string().trim().max(256).optional(),
  pathPrefix: z.string().trim().max(200).optional().default("learning-center/images"),
  publicBaseUrl: z.string().trim().max(2048).optional().default(""),
});
export type SaveCosStorageConfigInput = z.infer<typeof saveCosStorageConfigInputSchema>;

export const mcpTokenItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  tokenPrefix: z.string(),
  lastUsedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type McpTokenItem = z.infer<typeof mcpTokenItemSchema>;

export const mcpTokenCreatedSchema = z.object({
  token: mcpTokenItemSchema,
  secret: z.string(),
});
export type McpTokenCreated = z.infer<typeof mcpTokenCreatedSchema>;

export const userPreferencesSchema = z.object({
  themeMode: themeModeSchema,
  readerPreferences: readerPreferencesSchema,
  aiPreferences: aiPreferencesSchema,
});
export type UserPreferences = z.infer<typeof userPreferencesSchema>;

export const updateUserPreferencesInputSchema = z.object({
  themeMode: themeModeSchema.optional(),
  readerPreferences: readerPreferencesSchema.partial().optional(),
  aiPreferences: aiPreferencesSchema.partial().optional(),
});
export type UpdateUserPreferencesInput = z.infer<typeof updateUserPreferencesInputSchema>;

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  themeMode: "system",
  readerPreferences: DEFAULT_READER_PREFERENCES,
  aiPreferences: DEFAULT_AI_PREFERENCES,
};

export const systemVersionInfoSchema = z.object({
  version: z.string(),
  revision: z.string(),
  buildTime: z.string(),
  nodeVersion: z.string(),
});
export type SystemVersionInfo = z.infer<typeof systemVersionInfoSchema>;
