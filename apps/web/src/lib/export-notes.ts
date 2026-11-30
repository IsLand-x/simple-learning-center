import type { BookItem, DiscussionItem, HighlightItem } from "@learning-center/shared";

export function buildBookNotesMarkdown({
  book,
  highlights,
  discussions,
}: {
  book: BookItem;
  highlights: HighlightItem[];
  discussions: DiscussionItem[];
}): string {
  const lines: string[] = [];
  lines.push(`# 《${book.title}》读书笔记`);
  if (book.author) {
    lines.push(`> 作者：${book.author}`);
  }
  lines.push(
    `> 进度：${Math.round(book.progress)}% · 导出时间：${new Date().toLocaleDateString("zh-CN")}`,
  );
  lines.push("");

  const regularNotes = highlights.filter((h) => (h.kind ?? "highlight") !== "term");
  const terms = highlights.filter((h) => h.kind === "term");

  if (regularNotes.length > 0) {
    lines.push("## 高亮与批注");
    lines.push("");
    const grouped = new Map<string, HighlightItem[]>();
    for (const item of regularNotes) {
      const ch = item.chapter?.trim() || "未分类章节";
      const list = grouped.get(ch) ?? [];
      list.push(item);
      grouped.set(ch, list);
    }
    for (const [chapter, list] of grouped) {
      lines.push(`### ${chapter}`);
      lines.push("");
      for (const item of list) {
        lines.push(`> ${item.text.replace(/\n+/g, "\n> ")}`);
        if (item.comment?.trim()) {
          lines.push("");
          lines.push(`**笔记**：${item.comment.trim()}`);
        }
        lines.push("");
      }
    }
  }

  if (terms.length > 0) {
    lines.push("## 术语表");
    lines.push("");
    for (const term of terms) {
      lines.push(`### ${term.text}`);
      if (term.chapter) {
        lines.push(`*出处：${term.chapter}*`);
      }
      if (term.definition?.trim()) {
        lines.push("");
        lines.push(term.definition.trim());
      }
      lines.push("");
    }
  }

  if (discussions.length > 0) {
    lines.push("## 深度讨论");
    lines.push("");
    for (const d of discussions) {
      lines.push(`### ${d.question}`);
      if (d.source?.chapter) {
        lines.push(`*出处：${d.source.chapter}*`);
      }
      lines.push("");
      lines.push(d.content.trim());
      lines.push("");
    }
  }

  return `${lines.join("\n").trim()}\n`;
}

export function downloadMarkdownFile(filename: string, content: string) {
  const safeName = filename.replace(/[\\/:*?"<>|]+/g, "_").trim() || "notes";
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName.endsWith(".md") ? safeName : `${safeName}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
