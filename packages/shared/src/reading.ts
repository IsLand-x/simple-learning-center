import { z } from "zod";

export const readerThemeValues = [
  "paper",
  "ivory",
  "mist",
  "celadon",
  "twilight",
  "rice",
  "azure",
  "ink",
  "parchment",
  "blossom",
  "lavender",
  "forest",
  "graphite",
  "oled",
  "snow",
  "oat",
  "sage",
  "taupe",
  "slate",
  "plum",
  "custom",
] as const;

export const readerThemeSchema = z.enum(readerThemeValues);
export type ReaderTheme = z.infer<typeof readerThemeSchema>;

export const readerFontValues = [
  "system-serif",
  "source-serif",
  "sans",
  "kai",
  "bright",
  "pingfang",
] as const;
export const readerFontSchema = z.enum(readerFontValues);
export type ReaderFont = z.infer<typeof readerFontSchema>;

export const readerDensitySchema = z.enum(["compact", "balanced", "relaxed"]);
export type ReaderDensity = z.infer<typeof readerDensitySchema>;

export const readerTextureSchema = z.enum(["none", "paper", "grain", "linen"]);
export type ReaderTexture = z.infer<typeof readerTextureSchema>;

export const readerCustomStyleSchema = z.object({
  fontFamily: readerFontSchema,
  paperColor: z.string(),
  textColor: z.string(),
  texture: readerTextureSchema,
  fontSize: z.number().min(12).max(36),
  density: readerDensitySchema,
});
export type ReaderCustomStyle = z.infer<typeof readerCustomStyleSchema>;

export const readerPreferencesSchema = z.object({
  fontSize: z.number().min(12).max(36),
  lineHeight: z.number().min(1.2).max(2.6),
  theme: readerThemeSchema,
  fontFamily: readerFontSchema,
  customStyle: readerCustomStyleSchema,
  paragraphStyle: z.enum(["book", "spaced"]).optional().default("book"),
  tocWidth: z.number().min(200).max(480),
  panelWidth: z.number().min(300).max(800),
  tocCollapsed: z.boolean(),
});
export type ReaderPreferences = z.infer<typeof readerPreferencesSchema>;

export const DEFAULT_READER_PREFERENCES: ReaderPreferences = {
  fontSize: 18,
  lineHeight: 1.8,
  theme: "paper",
  fontFamily: "system-serif",
  customStyle: {
    fontFamily: "system-serif",
    paperColor: "#faf8f4",
    textColor: "#26231f",
    texture: "none",
    fontSize: 18,
    density: "balanced",
  },
  paragraphStyle: "book",
  tocWidth: 260,
  panelWidth: 400,
  tocCollapsed: false,
};

export const highlightKindSchema = z.enum(["highlight", "comment", "term"]);
export type HighlightKind = z.infer<typeof highlightKindSchema>;

export const highlightItemSchema = z.object({
  id: z.string(),
  bookId: z.string(),
  kind: highlightKindSchema.optional().default("highlight"),
  definition: z.string().nullable().optional(),
  text: z.string(),
  cfi: z.string(),
  chapter: z.string(),
  page: z.number().nullable().optional(),
  comment: z.string().nullable().optional(),
  commentUpdatedAt: z.number().nullable().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type HighlightItem = z.infer<typeof highlightItemSchema>;

export const createHighlightInputSchema = z.object({
  id: z.string().min(1).max(200).optional(),
  kind: highlightKindSchema.optional().default("highlight"),
  text: z.string().min(1).max(20000),
  cfi: z.string().max(4000).default(""),
  chapter: z.string().max(500).default(""),
  page: z.number().int().min(0).nullable().optional(),
  comment: z.string().max(50000).nullable().optional(),
  definition: z.string().max(50000).nullable().optional(),
});
export type CreateHighlightInput = z.infer<typeof createHighlightInputSchema>;

export const updateHighlightInputSchema = z.object({
  kind: highlightKindSchema.optional(),
  comment: z.string().max(50000).nullable().optional(),
  definition: z.string().max(50000).nullable().optional(),
  text: z.string().min(1).max(20000).optional(),
  chapter: z.string().max(500).optional(),
  page: z.number().int().min(0).nullable().optional(),
});
export type UpdateHighlightInput = z.infer<typeof updateHighlightInputSchema>;

export const readingSessionSchema = z.object({
  id: z.string(),
  bookId: z.string(),
  startedAt: z.number(),
  endedAt: z.number(),
  durationMs: z.number(),
});
export type ReadingSession = z.infer<typeof readingSessionSchema>;

export const createReadingSessionInputSchema = z.object({
  id: z.string().min(1).max(200).optional(),
  startedAt: z.number().int().min(0),
  endedAt: z.number().int().min(0),
  durationMs: z.number().int().min(0),
});
export type CreateReadingSessionInput = z.infer<typeof createReadingSessionInputSchema>;

export const mindMapSourceSchema = z.object({
  passageId: z.string(),
  chapter: z.string(),
  href: z.string(),
  cfi: z.string().optional(),
  quote: z.string(),
});
export type MindMapSource = z.infer<typeof mindMapSourceSchema>;

export const mindMapNodeSchema = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  title: z.string(),
  sources: z.array(mindMapSourceSchema),
});
export type MindMapNode = z.infer<typeof mindMapNodeSchema>;

export const chapterMindMapSchema = z.object({
  id: z.string(),
  version: z.literal(1),
  revision: z.number().int().min(1),
  bookId: z.string(),
  chapterId: z.string(),
  chapterTitle: z.string(),
  nodes: z.array(mindMapNodeSchema),
  model: z.string(),
  generatedAt: z.number(),
  updatedAt: z.number(),
});
export type ChapterMindMap = z.infer<typeof chapterMindMapSchema>;

export const discussionItemSchema = z.object({
  id: z.string(),
  bookId: z.string(),
  question: z.string(),
  content: z.string(),
  source: mindMapSourceSchema,
  conversationId: z.string().nullable().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
  deletedAt: z.number().nullable().optional(),
});
export type DiscussionItem = z.infer<typeof discussionItemSchema>;

export const createDiscussionInputSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  content: z.string().trim().min(1).max(100000),
  source: mindMapSourceSchema.optional(),
  conversationId: z.string().optional(),
});
export type CreateDiscussionInput = z.infer<typeof createDiscussionInputSchema>;

export const updateDiscussionInputSchema = z.object({
  question: z.string().trim().min(1).max(2000).optional(),
  content: z.string().trim().min(1).max(100000).optional(),
});
export type UpdateDiscussionInput = z.infer<typeof updateDiscussionInputSchema>;
