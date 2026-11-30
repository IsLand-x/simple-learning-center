import { z } from "zod";

export const aiReasoningEffortSchema = z.enum([
  "auto",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);
export type AiReasoningEffort = z.infer<typeof aiReasoningEffortSchema>;

export interface AiDialogueContentItem {
  type?: string;
  status?: string;
  [key: string]: unknown;
}

export const chatQuoteSchema = z.object({
  text: z.string(),
  chapter: z.string(),
});
export type ChatQuote = z.infer<typeof chatQuoteSchema>;

export const chatMessageSchema = z.object({
  id: z.string(),
  bookId: z.string(),
  conversationId: z.string(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  dialogueContent: z.array(z.record(z.unknown())).optional(),
  readAt: z.number().nullable().optional(),
  quote: chatQuoteSchema.nullable().optional(),
  createdAt: z.number(),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const chatSessionSchema = z.object({
  id: z.string(),
  bookId: z.string(),
  title: z.string(),
  providerId: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  reasoningEffort: aiReasoningEffortSchema.nullable().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type ChatSession = z.infer<typeof chatSessionSchema>;

export const chatSessionSummarySchema = chatSessionSchema.extend({
  messageCount: z.number().int().min(0),
  unreadCount: z.number().int().min(0),
});
export type ChatSessionSummary = z.infer<typeof chatSessionSummarySchema>;

export const conversationPageSchema = z.object({
  sessions: z.array(chatSessionSummarySchema),
  nextCursor: z.string().nullable(),
});
export type ConversationPage = z.infer<typeof conversationPageSchema>;

export const conversationMessagesPageSchema = z.object({
  session: chatSessionSchema.nullable(),
  messages: z.array(chatMessageSchema),
  nextCursor: z.string().nullable(),
});
export type ConversationMessagesPage = z.infer<typeof conversationMessagesPageSchema>;

export const aiProviderConfigViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  baseUrl: z.string(),
  hasApiKey: z.boolean(),
  apiKeyMasked: z.string().nullable(),
  models: z.array(z.string()),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type AiProviderConfigView = z.infer<typeof aiProviderConfigViewSchema>;

export const saveAiProviderInputSchema = z.object({
  id: z.string().min(1).max(200).optional(),
  name: z.string().trim().min(1).max(120),
  baseUrl: z.string().trim().url().max(2048),
  apiKey: z.string().trim().max(16384).optional(),
  models: z.array(z.string().trim().min(1).max(256)).max(200),
});
export type SaveAiProviderInput = z.infer<typeof saveAiProviderInputSchema>;

export const discoverModelsInputSchema = z.object({
  providerId: z.string().optional(),
  baseUrl: z.string().trim().min(1).max(2048),
  apiKey: z.string().trim().max(16384).optional().default(""),
});
export type DiscoverModelsInput = z.infer<typeof discoverModelsInputSchema>;

export const aiPreferencesSchema = z.object({
  providerId: z.string().nullable(),
  model: z.string(),
  reasoningEffort: aiReasoningEffortSchema,
  assistantPrompt: z.string().max(4000),
  autoHideReasoning: z.boolean(),
  hiddenPromptTemplateIds: z.array(z.string()),
});
export type AiPreferences = z.infer<typeof aiPreferencesSchema>;

export const DEFAULT_AI_PREFERENCES: AiPreferences = {
  providerId: null,
  model: "",
  reasoningEffort: "auto",
  assistantPrompt: "",
  autoHideReasoning: false,
  hiddenPromptTemplateIds: [],
};

export const aiJobPurposeSchema = z.enum(["chat", "term", "mindmap"]);
export type AiJobPurpose = z.infer<typeof aiJobPurposeSchema>;

export const aiJobStatusSchema = z.enum(["queued", "running", "completed", "failed", "cancelled"]);
export type AiJobStatus = z.infer<typeof aiJobStatusSchema>;

export const startAiJobInputSchema = z.object({
  bookId: z.string().min(1).max(200),
  conversationId: z.string().min(1).max(200).optional(),
  providerId: z.string().min(1).max(200),
  model: z.string().trim().min(1).max(256),
  reasoningEffort: aiReasoningEffortSchema.optional().default("auto"),
  purpose: aiJobPurposeSchema.optional().default("chat"),
  prompt: z.string().trim().min(1).max(50000).optional(),
  quote: chatQuoteSchema.optional(),
  currentText: z.string().max(30000).optional().default(""),
  chapterId: z.string().max(500).optional(),
  termText: z.string().max(1000).optional(),
  termCfi: z.string().max(4000).optional(),
  termChapter: z.string().max(500).optional(),
  termPage: z.number().int().min(0).optional(),
});
export type StartAiJobInput = z.infer<typeof startAiJobInputSchema>;

export interface AiJobSnapshot {
  id: string;
  bookId: string;
  conversationId: string;
  purpose: AiJobPurpose;
  status: AiJobStatus;
  revision: number;
  content: string;
  dialogueContent: AiDialogueContentItem[];
  discussionsRevision: number;
  mindMapId?: string;
  termHighlightId?: string;
  userMessage?: ChatMessage;
  assistantMessageId?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
}
