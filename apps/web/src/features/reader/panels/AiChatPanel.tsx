import type {
  AiDialogueContentItem,
  AiJobSnapshot,
  AiReasoningEffort,
  BookItem,
  ChatQuote,
} from "@learning-center/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  ArrowUpRight,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Plus,
  RotateCcw,
  Square,
  Trash2,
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

const STARTER_PROMPTS = [
  "梳理本章核心论点与逻辑脉络",
  "解释当前页面最难理解的概念",
  "结合全书语境，提出两个值得深挖的问题",
];

function extractAssistantText(items: AiDialogueContentItem[] | undefined, fallback: string): string {
  if (!items || items.length === 0) return fallback.trim();
  const text = items
    .filter((i) => i.type === "message")
    .map((i) =>
      Array.isArray(i.content)
        ? (i.content as Array<{ text?: string }>).map((p) => p.text ?? "").join("")
        : "",
    )
    .join("\n\n")
    .trim();
  return text || fallback.trim();
}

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
    <div className="flex flex-col gap-2.5">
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
              className="border-l border-border/80 pl-3 py-0.5 text-xs"
            >
              <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium text-muted-foreground/85 select-none hover:text-foreground">
                {active ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <ChevronRight className="size-3 transition-transform [details[open]>&]:rotate-90" />
                )}
                <span>{active ? "思考中…" : "思考过程"}</span>
              </summary>
              <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-muted-foreground/80">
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
              className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground/80"
            >
              {failed ? (
                <XCircle className="size-3 shrink-0 text-destructive" />
              ) : completed ? (
                <Check className="size-3 shrink-0 text-muted-foreground/70" />
              ) : (
                <Loader2 className="size-3 shrink-0 animate-spin" />
              )}
              <span>调用</span>
              <span className="truncate font-mono text-[11px] text-foreground/75">{name}</span>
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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const followLatestRef = useRef(true);
  const initializedBookRef = useRef<string | null>(null);

  const [conversationId, setConversationId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [activeJob, setActiveJob] = useState<AiJobSnapshot | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; alt?: string } | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [savingDiscussionMsgId, setSavingDiscussionMsgId] = useState<string | null>(null);

  const providersQuery = useAiProvidersQuery();
  const prefsQuery = usePreferencesQuery();
  const updatePrefs = useUpdatePreferencesMutation();
  const conversationsQuery = useConversationsQuery(book.id);
  const messagesQuery = useConversationMessagesQuery(conversationId);

  const providers = providersQuery.data ?? [];
  const aiPrefs = prefsQuery.data?.aiPreferences;
  const sessions = conversationsQuery.data?.sessions ?? [];
  const messages = conversationId ? (messagesQuery.data?.messages ?? []) : [];

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === conversationId) ?? null,
    [sessions, conversationId],
  );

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

  // Reset session selection when switching to a different book
  useEffect(() => {
    initializedBookRef.current = null;
    setConversationId(null);
    setActiveJob(null);
  }, [book.id]);

  // Select latest conversation ONCE per book on initial load (never override explicit "新对话")
  useEffect(() => {
    if (initializedBookRef.current === book.id) return;
    if (!conversationsQuery.isSuccess) return;
    initializedBookRef.current = book.id;
    if (!conversationId && sessions[0] && !pendingQuote) {
      setConversationId(sessions[0].id);
    }
  }, [book.id, conversationsQuery.isSuccess, sessions, conversationId, pendingQuote]);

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

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text) return;
    if (!selectedProvider || !selectedModel) {
      toast.error("请先在设置中配置 AI 模型供应商与模型");
      return;
    }
    if (activeJob && ["queued", "running"].includes(activeJob.status)) return;

    const quoteToSend = pendingQuote ?? undefined;
    if (!overrideText) setInput("");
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
      if (!overrideText) setInput(text);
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
      {/* Quiet Conversation Sub-Bar */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/55 px-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex min-w-0 max-w-[75%] cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
            >
              <span className="truncate font-medium text-foreground/85">
                {activeSession?.title || "新对话"}
              </span>
              <ChevronDown className="size-3 shrink-0 opacity-60" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64 max-h-80 overflow-y-auto">
            <DropdownMenuLabel>对话记录（{sessions.length}）</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {sessions.length === 0 ? (
              <p className="px-2 py-3 text-center text-xs text-muted-foreground">暂无对话记录</p>
            ) : (
              sessions.map((s) => (
                <DropdownMenuItem
                  key={s.id}
                  className={cn(
                    "group justify-between gap-2",
                    s.id === conversationId && "bg-foreground/[0.06] font-medium",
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
                    className="rounded p-0.5 text-muted-foreground opacity-80 transition-opacity hover:text-destructive md:opacity-0 md:group-hover:opacity-100"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <button
          type="button"
          onClick={() => {
            initializedBookRef.current = book.id;
            setConversationId(null);
            setActiveJob(null);
            window.requestAnimationFrame(() => textareaRef.current?.focus());
          }}
          className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
        >
          <Plus className="size-3.5" />
          <span>新对话</span>
        </button>
      </div>

      {/* Messages Scroll Area */}
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          followLatestRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 40;
        }}
        className="editorial-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-5"
      >
        {providers.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center">
            <p className="font-editorial-serif text-[15px] font-medium text-foreground">
              尚未配置伴读模型
            </p>
            <p className="mt-1.5 max-w-[240px] text-xs leading-relaxed text-muted-foreground">
              前往设置页添加任意 OpenAI 兼容供应商与模型后即可开始对话
            </p>
            <Button variant="accent" size="sm" asChild className="mt-4">
              <Link to="/settings">前往设置</Link>
            </Button>
          </div>
        ) : messages.length === 0 && !activeJob ? (
          <div className="flex h-full flex-col justify-center py-6">
            <div className="mb-5">
              <p className="font-editorial-serif text-[16px] font-medium leading-snug text-foreground">
                与《{book.title}》对话
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                可结合全书正文、当前阅读页、你的高亮笔记与联网资料作答
              </p>
            </div>
            <div className="divide-y divide-border/55 border-y border-border/55">
              {STARTER_PROMPTS.map((promptText) => (
                <button
                  key={promptText}
                  type="button"
                  disabled={!selectedModel}
                  onClick={() => void handleSend(promptText)}
                  className="group flex w-full cursor-pointer items-center justify-between gap-3 py-3 text-left text-[13px] text-foreground/85 transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span>{promptText}</span>
                  <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg, idx) => {
              const prevUserMsg =
                msg.role === "assistant"
                  ? [...messages.slice(0, idx)].reverse().find((m) => m.role === "user")
                  : undefined;
              const assistantPlainText =
                msg.role === "assistant"
                  ? extractAssistantText(msg.dialogueContent, msg.content)
                  : "";
              return (
                <div
                  key={msg.id}
                  className={cn(
                    "group flex flex-col gap-1.5",
                    msg.role === "user" ? "items-end" : "items-start",
                  )}
                >
                  {msg.quote?.text && (
                    <div className="max-w-[92%] rounded-r-md border-l-2 border-editorial-amber/75 bg-editorial-amber-soft/50 px-2.5 py-1.5 text-[11.5px] text-muted-foreground">
                      <div className="truncate font-medium text-foreground/75">
                        {msg.quote.chapter || "引用原文"}
                      </div>
                      <p className="mt-0.5 line-clamp-3 font-editorial-serif leading-relaxed text-foreground/85">
                        {msg.quote.text}
                      </p>
                    </div>
                  )}

                  {msg.role === "user" ? (
                    <div className="max-w-[90%] rounded-2xl rounded-tr-sm bg-foreground/[0.055] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-foreground">
                      <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                    </div>
                  ) : (
                    <div className="w-full text-[13.5px] leading-relaxed text-foreground">
                      <DialogueItemsView
                        items={msg.dialogueContent}
                        fallbackContent={msg.content}
                        autoHideReasoning={Boolean(aiPrefs?.autoHideReasoning)}
                        isRunning={false}
                        onImageClick={(src, alt) => setLightboxImage({ src, alt })}
                      />
                      {assistantPlainText && (
                        <div className="mt-2 flex items-center gap-1 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(assistantPlainText);
                              setCopiedMsgId(msg.id);
                              toast.success("已复制回答");
                              window.setTimeout(
                                () => setCopiedMsgId((cur) => (cur === msg.id ? null : cur)),
                                1500,
                              );
                            }}
                            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
                          >
                            {copiedMsgId === msg.id ? (
                              <Check className="size-3 text-editorial-amber" />
                            ) : (
                              <Copy className="size-3" />
                            )}
                            <span>复制</span>
                          </button>

                          <button
                            type="button"
                            disabled={savingDiscussionMsgId === msg.id}
                            onClick={async () => {
                              setSavingDiscussionMsgId(msg.id);
                              try {
                                const q =
                                  prevUserMsg?.content.trim().slice(0, 80) ||
                                  `关于《${book.title}》的讨论`;
                                await api.createDiscussion(book.id, {
                                  question: q,
                                  content: assistantPlainText,
                                });
                                void qc.invalidateQueries({
                                  queryKey: queryKeys.discussions(book.id),
                                });
                                toast.success("已沉淀到笔记 · 讨论");
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : "保存讨论失败");
                              } finally {
                                setSavingDiscussionMsgId(null);
                              }
                            }}
                            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground disabled:opacity-50"
                          >
                            <BookmarkPlus className="size-3" />
                            <span>存为讨论</span>
                          </button>

                          {prevUserMsg?.content && !isStreaming && (
                            <button
                              type="button"
                              onClick={() => void handleSend(prevUserMsg.content)}
                              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
                            >
                              <RotateCcw className="size-3" />
                              <span>重新生成</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Streaming Active Job */}
            {activeJob && activeJob.conversationId === conversationId && (
              <div className="flex flex-col gap-2">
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

      {/* Unified Tactile Composer */}
      <div className="shrink-0 border-t border-border/55 bg-background px-3 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))]">
        <div className="rounded-2xl border border-border/80 bg-card/75 px-3 pt-2.5 pb-2 transition-colors focus-within:border-foreground/35">
          {pendingQuote && (
            <div className="mb-2 flex items-start justify-between gap-2 rounded-r-md border-l-2 border-editorial-amber/80 bg-editorial-amber-soft/50 px-2.5 py-1.5 text-xs">
              <div className="min-w-0">
                <span className="text-[11px] font-medium text-foreground/75">
                  {pendingQuote.chapter || "引用原文"}
                </span>
                <p className="mt-0.5 line-clamp-2 font-editorial-serif text-foreground/85">
                  {pendingQuote.text}
                </p>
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

          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleSend();
              }
            }}
            rows={2}
            placeholder="围绕本书提问…（Enter 发送，Shift+Enter 换行）"
            className="w-full max-h-36 min-h-[44px] resize-none bg-transparent text-[13.5px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/65"
          />

          <div className="mt-1 flex items-center justify-between gap-2">
            {/* Quiet Borderless Model & Reasoning Triggers */}
            <div className="flex min-w-0 items-center gap-0.5">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex h-7 max-w-[168px] cursor-pointer items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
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
                    className="flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-[11.5px] text-muted-foreground/85 transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
                  >
                    <span>推理·{EFFORT_LABELS[reasoningEffort]}</span>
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
              <button
                type="button"
                aria-label="停止生成"
                title="停止生成"
                onClick={() => activeJob && void api.cancelAiJob(activeJob.id)}
                className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-destructive text-destructive-foreground transition-opacity hover:opacity-90"
              >
                <Square className="size-3 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                aria-label="发送"
                title="发送 (Enter)"
                disabled={!input.trim() || !selectedModel}
                onClick={() => void handleSend()}
                className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-foreground text-background transition-all hover:opacity-88 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ArrowUp className="size-4" />
              </button>
            )}
          </div>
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
                className="max-h-[70vh] w-full rounded-md bg-muted/30 object-contain"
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
