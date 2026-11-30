import type { DiscussionItem } from "@learning-center/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MessagesSquare, Pencil, Plus, Trash2 } from "lucide-react";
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
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-border px-3">
        <div className="flex items-center gap-1.5">
          <MessagesSquare className="size-4 text-muted-foreground" />
          <span className="text-[13px] font-medium">讨论（{discussions.length}）</span>
        </div>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            setEditingId(null);
            setQuestion("");
            setContent("");
            setCreating((v) => !v);
          }}
        >
          <Plus className="size-3.5" />
          新建
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-3">
        {creating && (
          <div className="rounded-lg border border-border bg-card p-3 space-y-2">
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
          <div className="flex h-full flex-col items-center justify-center p-6 text-center text-muted-foreground">
            <MessagesSquare className="mb-2 size-7 opacity-40" />
            <p className="text-xs">
              在 AI 对话中说「保存到讨论」，或点击右上角手动整理问答卡片
            </p>
          </div>
        ) : (
          discussions.map((d) => {
            const isEditing = editingId === d.id;
            return (
              <div key={d.id} className="rounded-lg border border-border bg-card p-3 space-y-2">
                {isEditing ? (
                  <div className="space-y-2">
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
                      <h3 className="text-[13.5px] font-semibold leading-snug">{d.question}</h3>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon-sm"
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
                        className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        出处：{d.source.chapter}
                      </button>
                    )}
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
