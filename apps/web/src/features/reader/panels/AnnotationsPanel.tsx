import type { BookItem, DiscussionItem, HighlightItem } from "@learning-center/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDownUp, Copy, Download, Pencil, Search, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { MarkdownContent } from "@/components/MarkdownContent";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { queryKeys } from "@/hooks/useQueries";
import { api } from "@/lib/api";
import { buildBookNotesMarkdown, downloadMarkdownFile } from "@/lib/export-notes";

export function AnnotationsPanel({
  book,
  mode,
  highlights,
  discussions,
  onJumpToCfi,
}: {
  book: BookItem;
  mode: "highlights" | "comments" | "glossary";
  highlights: HighlightItem[];
  discussions: DiscussionItem[];
  onJumpToCfi: (cfi: string) => void;
}) {
  const qc = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [filter, setFilter] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");

  const baseItems = useMemo(
    () =>
      highlights.filter((h) => {
        const kind = h.kind ?? "highlight";
        if (mode === "glossary") return kind === "term";
        if (mode === "comments") return Boolean(h.comment?.trim());
        // Regular highlight list excludes comment-only marks and terms
        return kind === "highlight";
      }),
    [highlights, mode],
  );

  const items = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const filtered = q
      ? baseItems.filter(
          (h) =>
            h.text.toLowerCase().includes(q) ||
            (h.comment ?? "").toLowerCase().includes(q) ||
            (h.definition ?? "").toLowerCase().includes(q) ||
            (h.chapter ?? "").toLowerCase().includes(q),
        )
      : baseItems;
    return [...filtered].sort((a, b) =>
      sortOrder === "newest" ? b.createdAt - a.createdAt : a.createdAt - b.createdAt,
    );
  }, [baseItems, filter, sortOrder]);

  const updateMutation = useMutation({
    mutationFn: ({ id, comment }: { id: string; comment: string | null }) =>
      api.updateHighlight(book.id, id, { comment }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.highlights(book.id) });
      setEditingId(null);
      toast.success("评论已更新");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "更新失败"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteHighlight(book.id, id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.highlights(book.id) });
      toast.success("已删除");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "删除失败"),
  });

  const handleDeleteComment = (item: HighlightItem) => {
    if (item.kind === "comment") {
      deleteMutation.mutate(item.id);
    } else {
      updateMutation.mutate({ id: item.id, comment: null });
    }
  };

  const handleExportCopy = () => {
    const md = buildBookNotesMarkdown({ book, highlights, discussions });
    void navigator.clipboard.writeText(md);
    toast.success("已复制全书 Markdown 笔记到剪贴板");
  };

  const handleExportDownload = () => {
    const md = buildBookNotesMarkdown({ book, highlights, discussions });
    downloadMarkdownFile(`${book.title}-读书笔记.md`, md);
    toast.success("已导出 Markdown 笔记文件");
  };

  const unitLabel = mode === "highlights" ? "条高亮" : mode === "comments" ? "条评论" : "个术语";
  const hasAnyNotes = highlights.length > 0 || discussions.length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Compact Filter, Sort & Markdown Export Sub-Bar */}
      {(baseItems.length > 0 || hasAnyNotes) && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/45 px-3 py-2">
          {baseItems.length > 3 ? (
            <div className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md bg-foreground/[0.035] px-2">
              <Search className="size-3 shrink-0 text-muted-foreground/70" />
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder={`筛选 ${baseItems.length} ${unitLabel}…`}
                className="w-full min-w-0 bg-transparent text-[11.5px] text-foreground outline-none placeholder:text-muted-foreground/65"
              />
              {filter && (
                <button
                  type="button"
                  aria-label="清空筛选"
                  onClick={() => setFilter("")}
                  className="cursor-pointer text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          ) : (
            <span className="px-1 text-[11px] text-muted-foreground/80">
              共 {baseItems.length} {unitLabel}
            </span>
          )}

          <div className="flex shrink-0 items-center gap-0.5">
            {baseItems.length > 1 && (
              <button
                type="button"
                title={sortOrder === "newest" ? "当前：最新优先（点击切换）" : "当前：最早优先（点击切换）"}
                onClick={() => setSortOrder((s) => (s === "newest" ? "oldest" : "newest"))}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
              >
                <ArrowDownUp className="size-3" />
                <span>{sortOrder === "newest" ? "最新" : "最早"}</span>
              </button>
            )}

            {hasAnyNotes && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    title="导出全书笔记 (Markdown)"
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
                  >
                    <Download className="size-3" />
                    <span>导出</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={handleExportCopy}>
                    <Copy className="size-3.5" />
                    复制全书笔记 Markdown
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleExportDownload}>
                    <Download className="size-3.5" />
                    下载 .md 文件
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      )}

      <div className="editorial-scroll min-h-0 flex-1 overflow-y-auto">
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <p className="text-xs leading-relaxed text-muted-foreground">
              {filter.trim()
                ? `未找到匹配「${filter.trim()}」的记录`
                : mode === "highlights"
                  ? "在正文中划选文字即可留下高亮摘录"
                  : mode === "comments"
                    ? "划选文字并点击「评论」即可写下阅读批注"
                    : "划选术语并点击「查词」，释义会自动沉淀于此"}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/55">
            {items.map((item) => {
              const isEditing = editingId === item.id;
              return (
                <article
                  key={item.id}
                  className="group px-4 py-3.5 transition-colors hover:bg-foreground/[0.02]"
                >
                  <button
                    type="button"
                    onClick={() => item.cfi && onJumpToCfi(item.cfi)}
                    className="w-full cursor-pointer text-left"
                  >
                    <p className="line-clamp-4 border-l-2 border-editorial-amber/75 pl-2.5 font-editorial-serif text-[13.5px] leading-relaxed text-foreground">
                      {item.text}
                    </p>
                  </button>

                  {mode === "glossary" && item.definition && (
                    <div className="mt-2.5 pl-3 text-[12.5px] leading-relaxed text-foreground/85">
                      <MarkdownContent content={item.definition} />
                    </div>
                  )}

                  {mode !== "glossary" && !isEditing && item.comment && (
                    <p className="mt-2.5 whitespace-pre-wrap pl-3 text-[13px] leading-relaxed text-muted-foreground">
                      {item.comment}
                    </p>
                  )}

                  {isEditing && (
                    <div className="mt-2.5 space-y-2 pl-3">
                      <Textarea
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                            e.preventDefault();
                            updateMutation.mutate({
                              id: item.id,
                              comment: editText.trim() || null,
                            });
                          }
                        }}
                        className="min-h-[72px] text-xs"
                      />
                      <div className="flex justify-end gap-1.5">
                        <Button variant="ghost" size="xs" onClick={() => setEditingId(null)}>
                          取消
                        </Button>
                        <Button
                          variant="accent"
                          size="xs"
                          title="Cmd/Ctrl + Enter 保存"
                          onClick={() =>
                            updateMutation.mutate({
                              id: item.id,
                              comment: editText.trim() || null,
                            })
                          }
                        >
                          保存
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="mt-2.5 flex items-center justify-between gap-2 pl-3 text-[11px] text-muted-foreground/75">
                    <span className="truncate">{item.chapter || "正文"}</span>
                    <div className="flex shrink-0 items-center gap-0.5 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                      {mode !== "glossary" && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="编辑评论"
                          onClick={() => {
                            setEditingId(item.id);
                            setEditText(item.comment ?? "");
                          }}
                        >
                          <Pencil className="size-3" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="删除"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() =>
                          mode === "comments"
                            ? handleDeleteComment(item)
                            : deleteMutation.mutate(item.id)
                        }
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
