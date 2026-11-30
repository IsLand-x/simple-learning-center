import { z } from "zod";

export interface TocItem {
  id: string;
  href: string;
  label: string;
  subitems?: TocItem[];
}

export const tocItemSchema: z.ZodType<TocItem> = z.lazy(() =>
  z.object({
    id: z.string(),
    href: z.string(),
    label: z.string(),
    subitems: z.array(tocItemSchema).optional(),
  }),
);

export const bookKindSchema = z.enum(["demo", "epub"]);
export type BookKind = z.infer<typeof bookKindSchema>;

export const bookItemSchema = z.object({
  id: z.string(),
  kind: bookKindSchema,
  title: z.string(),
  author: z.string(),
  fileName: z.string(),
  fileSize: z.number(),
  coverUrl: z.string().nullable().optional(),
  coverDataUrl: z.string().nullable().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
  pinnedAt: z.number().nullable().optional(),
  archivedAt: z.number().nullable().optional(),
  progress: z.number(),
  currentCfi: z.string().nullable().optional(),
  currentChapter: z.string(),
  currentPage: z.number().nullable().optional(),
  totalPages: z.number().nullable().optional(),
  locationUpdatedAt: z.number().nullable().optional(),
  toc: z.array(tocItemSchema),
  deletedAt: z.number().nullable().optional(),
});
export type BookItem = z.infer<typeof bookItemSchema>;

export const updateBookInputSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  author: z.string().trim().max(200).optional(),
  pinned: z.boolean().optional(),
  archived: z.boolean().optional(),
  toc: z.array(tocItemSchema).optional(),
});
export type UpdateBookInput = z.infer<typeof updateBookInputSchema>;

export const updateBookProgressInputSchema = z.object({
  progress: z.number().min(0).max(100),
  currentCfi: z.string().nullable().optional(),
  currentChapter: z.string().max(500).optional(),
  currentPage: z.number().int().min(0).nullable().optional(),
  totalPages: z.number().int().min(0).nullable().optional(),
  locationUpdatedAt: z.number().int().min(0).optional(),
});
export type UpdateBookProgressInput = z.infer<typeof updateBookProgressInputSchema>;

export const bookListSchema = z.object({
  id: z.string(),
  name: z.string(),
  note: z.string(),
  bookIds: z.array(z.string()),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type BookList = z.infer<typeof bookListSchema>;

export const createBookListInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  note: z.string().max(2000).optional().default(""),
  bookIds: z.array(z.string()).max(10000).optional().default([]),
});
export type CreateBookListInput = z.infer<typeof createBookListInputSchema>;

export const updateBookListInputSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  note: z.string().max(2000).optional(),
  bookIds: z.array(z.string()).max(10000).optional(),
});
export type UpdateBookListInput = z.infer<typeof updateBookListInputSchema>;

export const bookShareStatusSchema = z.object({
  shared: z.boolean(),
  token: z.string().nullable(),
  createdAt: z.number().nullable(),
});
export type BookShareStatus = z.infer<typeof bookShareStatusSchema>;

export const bookResourceItemSchema = z.object({
  imageId: z.string(),
  title: z.string(),
  savedAt: z.number(),
  url: z.string(),
});
export type BookResourceItem = z.infer<typeof bookResourceItemSchema>;

export const createBookResourceInputSchema = z.object({
  imageId: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
});
export type CreateBookResourceInput = z.infer<typeof createBookResourceInputSchema>;

export const renameBookResourceInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
});
export type RenameBookResourceInput = z.infer<typeof renameBookResourceInputSchema>;

export const bookPassageSchema = z.object({
  id: z.string(),
  chapter: z.string(),
  href: z.string(),
  text: z.string(),
  sectionIndex: z.number().int().min(0),
  chapterIds: z.array(z.string()).optional(),
  cfi: z.string().optional(),
});
export type BookPassage = z.infer<typeof bookPassageSchema>;

export const searchIndexPayloadSchema = z.object({
  version: z.number().int().min(2).max(3),
  bookId: z.string().min(1),
  fileSize: z.number().int().min(0),
  passages: z.array(bookPassageSchema),
});
export type SearchIndexPayload = z.infer<typeof searchIndexPayloadSchema>;

export type DoubanBookInfo =
  | {
      status: "matched";
      title: string;
      url: string;
      reviewsUrl: string;
      description: string;
      rating: number | null;
      reviews: Array<{ title: string; author: string; url: string }>;
      fetchedAt: number;
    }
  | { status: "not_found" | "unavailable"; searchUrl: string };
