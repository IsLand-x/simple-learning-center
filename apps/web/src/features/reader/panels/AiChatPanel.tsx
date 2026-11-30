import type {
  AiDialogueContentItem,
  AiJobSnapshot,
  AiReasoningEffort,
  BookItem,
  ChatQuote,
} from "@learning-center/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BookmarkPlus,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  History,
  Loader2,
  MessageSquarePlus,
  Quote,
  Send,
  Square,
  Trash2,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { MarkdownContent } from "@/components/MarkdownContent";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import {
  queryKeys,
  useAiProvidersQuery,
  useConversationMessagesQuery,
  useConversationsQuery,
  usePreferencesQuery,
  useUpdatePreferencesMutation,
} from "@/hooks/useQueries";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const EFFORT_LABELS: Record<AiReasoningEffort, string> = {
  auto: "自动",
  minimal: "极低",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "极高",
  max: "最大",
};

function DialogueItemsView({
  items,
  fallbackContent,
  autoHideReasoning,
  isRunning,
  onImageClick,
}: {
  items?: AiDialogueContentItem[];
  fallbackContent: string;
  autoHideReasoning: boolean;
  isRunning: boolean;
  onImageClick: (src: string, alt?: string) => void;
}) {
  if (!items || items.length === 0) {
    return <MarkdownContent content={fallbackContent} onImageClick={onImageClick} />;
  }

  return (
    <div className="flex flex-col gap-2">
      {items.map((item, idx) => {
        if (item.type === "reasoning") {
          const summaryList = Array.isArray(item.summary)
            ? (item.summary as Array<{ text?: string }>)
            : [];
          const text = summaryList.map((s) => s.text ?? "").join("\n").trim();
          if (!text) return null;
          const active = item.status === "in_progress" && isRunning;
          return (
            <details
              key={`r-${idx}`}
              open={active || !autoHideReasoning}
              className="rounded-md border border-border/70 bg-muted/40 px-2.5 py-1.5 text-xs"
            >
              <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium text-muted-foreground select-none">
                {active ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <ChevronRight className="size-3 transition-transform [details[open]>&]:rotate-90" />
                )}
                <span>{active ? "思考中…" : "思考过程"}</span>
              </summary>
              <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-muted-foreground/90">
                {text}
              </p>
            </details>
          );
        }

        if (item.type === "function_call") {
          const name = String(item.name ?? "工具");
          const failed = item.status === "failed";
          const completed = item.status === "completed";
          return (
            <div
              key={`t-${idx}`}
              className="inline-flex w-fit items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-[11px] text-muted-foreground"
            >
              {failed ? (
                <XCircle className="size-3 text-destructive" />
              ) : completed ? (
                <CheckCircle2 className="size-3 text-emerald-500" />
              ) : (
                <Loader2 className="size-3 animate-spin" />
              )}
              <Wrench className="size-2.5 opacity-70" />
              <span className="font-mono">{name}</span>
            </div>
          );
        }

        if (item.type === "message") {
          const parts = Array.isArray(item.content)
            ? (item.content as Array<{ text?: string }>)
            : [];
          const text = parts.map((p) => p.text ?? "").join("").trim();
          if (!text) return null;
          return <MarkdownContent key={`m-${idx}`} content={text} onImageClick={onImageClick} />;
        }

        return null;
      })}
    </div>
  );
}

export function AiChatPanel({
  book,
  pendingQuote,
  onClearQuote,
  getCurrentVisibleText,
}: {
  book: BookItem;
  pendingQuote: ChatQuote | null;
  onClearQuote: () => void;
  getCurrentVisibleText: () => string;
}) {
  const qc = useQueryClient();
  const scrollRef = useRef<HTMLDivElement>(null);
  const followLatestRef = useRef(true);

  const [conversationId, setConversationId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [activeJob, setActiveJob] = useState<AiJobSnapshot | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; alt?: string } | null>(null);

  const providersQuery = useAiProvidersQuery();
  const prefsQuery = usePreferencesQuery();
  const updatePrefs = useUpdatePreferencesMutation();
  const conversationsQuery = useConversationsQuery(book.id);
  const messagesQuery = useConversationMessagesQuery(conversationId);

  const providers = providersQuery.data ?? [];
  const aiPrefs = prefsQuery.data?.aiPreferences;
  const sessions = conversationsQuery.data?.sessions ?? [];
  const messages = messagesQuery.data?.messages ?? [];

  const selectedProvider = useMemo(() => {
    if (aiPrefs?.providerId) {
      const found = providers.find((p) => p.id === aiPrefs.providerId);
      if (found) return found;
    }
    return providers[0] ?? null;
  }, [providers, aiPrefs?.providerId]);

  const selectedModel = useMemo(() => {
    if (!selectedProvider) return "";
    if (aiPrefs?.model && selectedProvider.models.includes(aiPrefs.model)) {
      return aiPrefs.model;
    }
    return selectedProvider.models[0] ?? aiPrefs?.model ?? "";
  }, [selectedProvider, aiPrefs?.model]);

  const reasoningEffort: AiReasoningEffort = aiPrefs?.reasoningEffort ?? "auto";

  // Select latest conversation on initial load if none selected
  useEffect(() => {
    if (!conversationId && sessions[0] && !pendingQuote) {
      setConversationId(sessions[0].id);
    }
  }, [sessions, conversationId, pendingQuote]);

  // Resume any in-flight AI job for this book/conversation
  useEffect(() => {
    let unsub: (() => void) | undefined;
    let cancelled = false;
    void api.listAiJobs({ bookId: book.id }).then((jobs) => {
      if (cancelled) return;
      const running = jobs.find(
        (j) => j.purpose === "chat" && ["queued", "running"].includes(j.status),
      );
      if (!running) return;
      setActiveJob(running);
      setConversationId(running.conversationId);
      unsub = api.subscribeAiJob(running.id, (snapshot) => {
        setActiveJob(snapshot);
        if (!["queued", "running"].includes(snapshot.status)) {
          setActiveJob(null);
          void qc.invalidateQueries({ queryKey: queryKeys.conversations(book.id) });
          void qc.invalidateQueries({
            queryKey: queryKeys.conversationMessages(snapshot.conversationId),
          });
          if (snapshot.discussionsRevision > 0) {
            void qc.invalidateQueries({ queryKey: queryKeys.discussions(book.id) });
          }
          if (snapshot.status === "failed" && snapshot.error) {
            toast.error(snapshot.error);
          }
        }
      });
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [book.id, qc]);

  // Scroll tracking
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (followLatestRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, activeJob?.revision]);

  const deleteConvMutation = useMutation({
    mutationFn: (id: string) => api.deleteConversation(id),
    onSuccess: (_, id) => {
      void qc.invalidateQueries({ queryKey: queryKeys.conversations(book.id) });
      if (conversationId === id) setConversationId(null);
      setDeletingSessionId(null);
      toast.success("已从服务器数据目录删除该对话");
    },
  });

  const handleSend = async () => {
    const text = input.trim();
    if (!text) return;
    if (!selectedProvider || !selectedModel) {
      toast.error("请先在设置中配置 AI 模型供应商与模型");
      return;
    }
    if (activeJob && ["queued", "running"].includes(activeJob.status)) return;

    const quoteToSend = pendingQuote ?? undefined;
    setInput("");
    onClearQuote();
    followLatestRef.current = true;

    try {
      const job = await api.startAiJob({
        bookId: book.id,
        conversationId: conversationId ?? undefined,
        providerId: selectedProvider.id,
        model: selectedModel,
        reasoningEffort,
        purpose: "chat",
        prompt: text,
        quote: quoteToSend,
        currentText: getCurrentVisibleText(),
      });
      setConversationId(job.conversationId);
      setActiveJob(job);
      void qc.invalidateQueries({ queryKey: queryKeys.conversations(book.id) });
      void qc.invalidateQueries({ queryKey: queryKeys.conversationMessages(job.conversationId) });

      api.subscribeAiJob(job.id, (snapshot) => {
        setActiveJob(snapshot);
        if (snapshot.discussionsRevision > 0) {
          void qc.invalidateQueries({ queryKey: queryKeys.discussions(book.id) });
        }
        if (!["queued", "running"].includes(snapshot.status)) {
          setActiveJob(null);
          void qc.invalidateQueries({ queryKey: queryKeys.conversations(book.id) });
          void qc.invalidateQueries({
            queryKey: queryKeys.conversationMessages(snapshot.conversationId),
          });
          if (snapshot.status === "failed" && snapshot.error) {
            toast.error(snapshot.error);
          }
        }
      });
    } catch (err) {
      setInput(text);
      toast.error(err instanceof Error ? err.message : "发送失败");
    }
  };

  const handleSaveLightboxResource = async () => {
    if (!lightboxImage) return;
    const match = /\/knowledge-maps\/([0-9a-f-]{36})$/i.exec(lightboxImage.src);
    if (!match) return;
    try {
      await api.saveBookResource(book.id, {
        imageId: match[1]!,
        title: lightboxImage.alt || "AI 图示",
      });
      void qc.invalidateQueries({ queryKey: queryKeys.resources(book.id) });
      toast.success("已收藏到本书资源库");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "收藏失败");
    }
  };

  const isStreaming = Boolean(activeJob && ["queued", "running"].includes(activeJob.status));

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Header */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <Bot className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate text-[13px] font-medium">AI 助手</span>
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            title="新建对话"
            aria-label="新建对话"
            onClick={() => {
              setConversationId(null);
              setActiveJob(null);
            }}
          >
            <MessageSquarePlus className="size-4" />
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" title="历史对话" aria-label="历史对话">
                <History className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64 max-h-80 overflow-y-auto">
              <DropdownMenuLabel>历史对话（{sessions.length}）</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {sessions.length === 0 ? (
                <p className="px-2 py-3 text-center text-xs text-muted-foreground">暂无历史对话</p>
              ) : (
                sessions.map((s) => (
                  <DropdownMenuItem
                    key={s.id}
                    className={cn(
                      "justify-between gap-2",
                      s.id === conversationId && "bg-foreground/[0.06]",
                    )}
                    onClick={() => setConversationId(s.id)}
                  >
                    <span className="truncate">{s.title}</span>
                    <button
                      type="button"
                      title="删除对话"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeletingSessionId(s.id);
                      }}
                      className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </DropdownMenuItem>
                ))
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Messages Scroll Area */}
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          followLatestRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 40;
        }}
        className="min-h-0 flex-1 overflow-y-auto px-3 py-3 space-y-4"
      >
        {providers.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <Bot className="mb-2 size-8 text-muted-foreground/45" />
            <p className="text-sm font-medium">尚未配置 AI 模型</p>
            <p className="mt-1 text-xs text-muted-foreground">
              请前往设置页添加 OpenAI 兼容供应商与模型
            </p>
            <Button variant="outline" size="sm" asChild className="mt-3">
              <Link to="/settings">前往设置</Link>
            </Button>
          </div>
        ) : messages.length === 0 && !activeJob ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <Bot className="mb-2 size-8 text-muted-foreground/45" />
            <p className="text-sm font-medium">围绕《{book.title}》提问</p>
            <p className="mt-1 text-xs text-muted-foreground">
              助手可自动检索全书正文、当前章节、高亮与联网资料
            </p>
          </div>
        ) : (
          <>
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={cn("flex flex-col gap-1", msg.role === "user" ? "items-end" : "items-start")}
              >
                {msg.quote?.text && (
                  <div className="max-w-[92%] rounded-md border border-border bg-muted/60 px-2.5 py-1.5 text-[11.5px] text-muted-foreground">
                    <div className="flex items-center gap-1 font-medium text-foreground/80">
                      <Quote className="size-3 shrink-0" />
                      <span className="truncate">{msg.quote.chapter || "引用原文"}</span>
                    </div>
                    <p className="mt-0.5 line-clamp-3">{msg.quote.text}</p>
                  </div>
                )}
                <div
                  className={cn(
                    "max-w-[94%] rounded-lg px-3 py-2 text-[13.5px] leading-relaxed",
                    msg.role === "user"
                      ? "bg-muted text-foreground"
                      : "w-full bg-transparent px-1 text-foreground",
                  )}
                >
                  {msg.role === "user" ? (
                    <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                  ) : (
                    <DialogueItemsView
                      items={msg.dialogueContent}
                      fallbackContent={msg.content}
                      autoHideReasoning={Boolean(aiPrefs?.autoHideReasoning)}
                      isRunning={false}
                      onImageClick={(src, alt) => setLightboxImage({ src, alt })}
                    />
                  )}
                </div>
              </div>
            ))}

            {/* Streaming Active Job */}
            {activeJob && activeJob.conversationId === conversationId && (
              <div className="flex flex-col gap-1.5 px-1">
                <DialogueItemsView
                  items={activeJob.dialogueContent}
                  fallbackContent={activeJob.content}
                  autoHideReasoning={false}
                  isRunning={isStreaming}
                  onImageClick={(src, alt) => setLightboxImage({ src, alt })}
                />
                {isStreaming && activeJob.dialogueContent.length === 0 && (
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>正在连接模型…</span>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-border p-2.5 space-y-2 bg-background">
        {pendingQuote && (
          <div className="flex items-start justify-between gap-2 rounded-md border border-border bg-muted/50 px-2.5 py-1.5 text-xs">
            <div className="min-w-0">
              <span className="font-medium text-foreground/85">
                引用 · {pendingQuote.chapter || "当前章节"}
              </span>
              <p className="mt-0.5 line-clamp-2 text-muted-foreground">{pendingQuote.text}</p>
            </div>
            <button
              type="button"
              onClick={onClearQuote}
              aria-label="移除引用"
              className="shrink-0 cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}

        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void handleSend();
            }
          }}
          placeholder="输入问题…（Enter 发送，Shift+Enter 换行）"
          className="min-h-[68px] max-h-36 resize-none text-[13.5px]"
        />

        <div className="flex items-center justify-between gap-2">
          {/* Provider -> Model selector (collapsed displays only model name) */}
          <div className="flex min-w-0 items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex h-7 max-w-[170px] cursor-pointer items-center gap-1 rounded-full border border-border bg-muted/40 px-2.5 text-xs text-foreground transition-colors hover:bg-muted"
                >
                  <span className="truncate">{selectedModel || "选择模型"}</span>
                  <ChevronDown className="size-3 shrink-0 opacity-60" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>选择供应商与模型</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {providers.map((p) => (
                  <DropdownMenuSub key={p.id}>
                    <DropdownMenuSubTrigger>{p.name}</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="max-h-72 overflow-y-auto">
                      {p.models.map((m) => (
                        <DropdownMenuItem
                          key={m}
                          onClick={() =>
                            updatePrefs.mutate({
                              aiPreferences: { providerId: p.id, model: m },
                            })
                          }
                        >
                          <span className="truncate">{m}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  title="推理强度"
                  className="flex h-7 cursor-pointer items-center gap-1 rounded-full border border-border bg-muted/40 px-2 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <span>推理:{EFFORT_LABELS[reasoningEffort]}</span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {(Object.keys(EFFORT_LABELS) as AiReasoningEffort[]).map((level) => (
                  <DropdownMenuItem
                    key={level}
                    onClick={() =>
                      updatePrefs.mutate({ aiPreferences: { reasoningEffort: level } })
                    }
                  >
                    {EFFORT_LABELS[level]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {isStreaming ? (
            <Button
              variant="destructive"
              size="xs"
              onClick={() => activeJob && void api.cancelAiJob(activeJob.id)}
            >
              <Square className="size-3" />
              停止
            </Button>
          ) : (
            <Button
              variant="accent"
              size="xs"
              disabled={!input.trim() || !selectedModel}
              onClick={() => void handleSend()}
            >
              <Send className="size-3" />
              发送
            </Button>
          )}
        </div>
      </div>

      {/* Delete Conversation Confirm */}
      <ConfirmDialog
        open={Boolean(deletingSessionId)}
        onOpenChange={(o) => !o && setDeletingSessionId(null)}
        title="删除这段对话？"
        description="仅删除服务器数据目录中的历史记录，此操作不可撤销。"
        confirmLabel="删除"
        destructive
        loading={deleteConvMutation.isPending}
        onConfirm={() => deletingSessionId && deleteConvMutation.mutate(deletingSessionId)}
      />

      {/* Lightbox */}
      <Dialog open={Boolean(lightboxImage)} onOpenChange={(o) => !o && setLightboxImage(null)}>
        <DialogContent className="max-w-3xl">
          <DialogTitle>{lightboxImage?.alt || "图片预览"}</DialogTitle>
          {lightboxImage && (
            <div className="flex flex-col gap-3">
              <img
                src={lightboxImage.src}
                alt={lightboxImage.alt || ""}
                className="max-h-[70vh] w-full rounded-md object-contain bg-muted/30"
              />
              {lightboxImage.src.includes("/knowledge-maps/") && (
                <div className="flex justify-end">
                  <Button variant="outline" size="sm" onClick={() => void handleSaveLightboxResource()}>
                    <BookmarkPlus className="size-3.5" />
                    收藏到本书资源库
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
