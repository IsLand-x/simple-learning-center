import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_READER_PREFERENCES,
  createHighlightInputSchema,
  saveAiProviderInputSchema,
  updateBookProgressInputSchema,
} from "../dist/index.js";

test("shared Zod schemas validate book progress, highlights, and AI providers", () => {
  const progress = updateBookProgressInputSchema.parse({
    progress: 55.5,
    currentCfi: "epubcfi(/6/4!/4/2)",
    currentChapter: "第二章",
  });
  assert.equal(progress.progress, 55.5);

  const highlight = createHighlightInputSchema.parse({
    text: "核心观点",
    cfi: "epubcfi(/6/4!/4/2)",
    chapter: "第二章",
  });
  assert.equal(highlight.kind, "highlight");

  const provider = saveAiProviderInputSchema.parse({
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    models: ["deepseek-chat"],
  });
  assert.equal(provider.models[0], "deepseek-chat");
  assert.equal(DEFAULT_READER_PREFERENCES.theme, "paper");
});
