import type { HighlightItem } from "@learning-center/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { MarkdownContent } from "@/components/MarkdownContent";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { queryKeys } from "@/hooks/useQueries";
import { api } from "@/lib/api";

export function AnnotationsPanel({
  bookId,
  mode,
  highlights,
  onJumpToCfi,
}: {
  bookId: string;
  mode: "highlights" | "comments" | "glossary";
  highlights: HighlightItem[];
  onJumpToCfi: (cfi: string) => void;
}) {
  const qc = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");

  const items = highlights.filter((h) => {
    const kind = h.kind ?? "highlight";
    if (mode === "glossary") return kind === "term";
    if (mode === "comments") return Boolean(h.comment?.trim());
    // Regular highlight list excludes comment-only marks and terms
    return kind === "highlight";
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, comment }: { id: string; comment: string | null }) =>
      api.updateHighlight(bookId, id, { comment }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.highlights(bookId) });
      setEditingId(null);
      toast.success("评论已更新");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "更新失败"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteHighlight(bookId, id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.highlights(bookId) });
      toast.success("已删除");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "删除失败"),
  });

  const handleDeleteComment = (item: HighlightItem) => {
    // Comment-kind marks delete the highlight together; regular highlights keep the highlight
    if (item.kind === "comment") {
      deleteMutation.mutate(item.id);
    } else {
      updateMutation.mutate({ id: item.id, comment: null });
    }
  };

  const unitLabel = mode === "highlights" ? "条高亮" : mode === "comments" ? "条评论" : "个术语";

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {items.length > 0 && (
        <div className="flex h-8 shrink-0 items-center border-b border-border/45 px-4 text-[11px] text-muted-foreground/75">
          共 {items.length} {unitLabel}
        </div>
      )}

      <div className="editorial-scroll min-h-0 flex-1 overflow-y-auto">
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <p className="text-xs leading-relaxed text-muted-foreground">
              {mode === "highlights"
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
                    <p className="mt-2.5 pl-3 whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground">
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
