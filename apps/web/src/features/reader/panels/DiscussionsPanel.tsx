import type { DiscussionItem } from "@learning-center/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { MarkdownContent } from "@/components/MarkdownContent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { queryKeys } from "@/hooks/useQueries";
import { api } from "@/lib/api";

export function DiscussionsPanel({
  bookId,
  discussions,
  onJumpToCfi,
}: {
  bookId: string;
  discussions: DiscussionItem[];
  onJumpToCfi: (cfi: string) => void;
}) {
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [content, setContent] = useState("");

  const createMutation = useMutation({
    mutationFn: () =>
      api.createDiscussion(bookId, { question: question.trim(), content: content.trim() }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.discussions(bookId) });
      setCreating(false);
      setQuestion("");
      setContent("");
      toast.success("已添加讨论");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "保存失败"),
  });

  const updateMutation = useMutation({
    mutationFn: (id: string) =>
      api.updateDiscussion(bookId, id, { question: question.trim(), content: content.trim() }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.discussions(bookId) });
      setEditingId(null);
      toast.success("讨论已更新");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "更新失败"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteDiscussion(bookId, id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.discussions(bookId) });
      toast.success("讨论已删除");
    },
  });

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Slim Action Bar */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border/55 px-4">
        <span className="text-[11px] text-muted-foreground/80">
          共 {discussions.length} 条讨论
        </span>
        <button
          type="button"
          onClick={() => {
            setEditingId(null);
            setQuestion("");
            setContent("");
            setCreating((v) => !v);
          }}
          className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
        >
          <Plus className="size-3.5" />
          <span>新建讨论</span>
        </button>
      </div>

      <div className="editorial-scroll min-h-0 flex-1 overflow-y-auto">
        {creating && (
          <div className="space-y-2.5 border-b border-border/60 bg-foreground/[0.02] px-4 py-3.5">
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="问题标题…"
              className="h-8 text-xs"
            />
            <Textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="记录 Markdown 笔记或讨论结论…"
              className="min-h-[96px] text-xs"
            />
            <div className="flex justify-end gap-1.5">
              <Button variant="ghost" size="xs" onClick={() => setCreating(false)}>
                取消
              </Button>
              <Button
                variant="accent"
                size="xs"
                disabled={!question.trim() || !content.trim() || createMutation.isPending}
                onClick={() => createMutation.mutate()}
              >
                保存
              </Button>
            </div>
          </div>
        )}

        {discussions.length === 0 && !creating ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <p className="text-xs leading-relaxed text-muted-foreground">
              在伴读对话中说「保存到讨论」，或点击右上角手动整理深度问答
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/55">
            {discussions.map((d) => {
              const isEditing = editingId === d.id;
              return (
                <article
                  key={d.id}
                  className="group space-y-2 px-4 py-4 transition-colors hover:bg-foreground/[0.015]"
                >
                  {isEditing ? (
                    <div className="space-y-2.5">
                      <Input
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                        className="h-8 text-xs"
                      />
                      <Textarea
                        value={content}
                        onChange={(e) => setContent(e.target.value)}
                        className="min-h-[100px] text-xs"
                      />
                      <div className="flex justify-end gap-1.5">
                        <Button variant="ghost" size="xs" onClick={() => setEditingId(null)}>
                          取消
                        </Button>
                        <Button
                          variant="accent"
                          size="xs"
                          disabled={!question.trim() || !content.trim()}
                          onClick={() => updateMutation.mutate(d.id)}
                        >
                          保存
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-editorial-serif text-[14.5px] font-medium leading-snug text-foreground">
                          {d.question}
                        </h3>
                        <div className="flex shrink-0 items-center gap-0.5 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="编辑讨论"
                            onClick={() => {
                              setCreating(false);
                              setEditingId(d.id);
                              setQuestion(d.question);
                              setContent(d.content);
                            }}
                          >
                            <Pencil className="size-3" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="删除讨论"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => deleteMutation.mutate(d.id)}
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        </div>
                      </div>
                      <MarkdownContent content={d.content} className="text-[13px]" />
                      {d.source?.chapter && (
                        <button
                          type="button"
                          onClick={() => d.source.cfi && onJumpToCfi(d.source.cfi)}
                          className="block cursor-pointer border-l-2 border-editorial-amber/60 pl-2 text-left text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                        >
                          出处：{d.source.chapter}
                        </button>
                      )}
                    </>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
