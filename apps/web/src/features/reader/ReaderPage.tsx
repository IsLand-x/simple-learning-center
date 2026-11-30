import type {
  ChatQuote,
  HighlightItem,
  ReaderPreferences,
  TocItem,
} from "@learning-center/shared";
import { DEFAULT_READER_PREFERENCES } from "@learning-center/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookMarked,
  Bot,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Highlighter,
  Image as ImageIcon,
  List,
  MessageSquare,
  MessagesSquare,
  Network,
  PanelLeft,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  queryKeys,
  useAiProvidersQuery,
  useBookQuery,
  useBookResourcesQuery,
  useDiscussionsQuery,
  useHighlightsQuery,
  usePreferencesQuery,
  useReadingSessionsQuery,
  useUpdatePreferencesMutation,
} from "@/hooks/useQueries";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useUiStore, type ReaderRightPanelTab } from "@/stores/ui-store";
import { DemoBookSurface } from "./DemoBookSurface";
import {
  EpubReaderSurface,
  type ReaderHighlightClickEvent,
  type ReaderLocationUpdate,
  type ReaderSelectionEvent,
  type ReaderSurfaceHandle,
} from "./EpubReaderSurface";
import { ReaderSettingsPopover } from "./ReaderSettingsPopover";
import { AiChatPanel } from "./panels/AiChatPanel";
import { AnnotationsPanel } from "./panels/AnnotationsPanel";
import { DiscussionsPanel } from "./panels/DiscussionsPanel";
import { ResourcesPanel, SearchPanel, TrajectoryPanel } from "./panels/ExtraPanels";
import { MindMapPanel } from "./panels/MindMapPanel";

const ACTIVITY_ITEMS: Array<{
  id: ReaderRightPanelTab;
  label: string;
  icon: typeof Bot;
}> = [
  { id: "ai", label: "AI", icon: Bot },
  { id: "highlights", label: "高亮", icon: Highlighter },
  { id: "comments", label: "评论", icon: MessageSquare },
  { id: "glossary", label: "术语", icon: BookMarked },
  { id: "discussions", label: "讨论", icon: MessagesSquare },
  { id: "mindmap", label: "导图", icon: Network },
  { id: "resources", label: "图示", icon: ImageIcon },
  { id: "search", label: "检索", icon: Search },
  { id: "trajectory", label: "轨迹", icon: Clock },
];

function TocTree({
  items,
  currentChapter,
  depth = 0,
  onSelect,
}: {
  items: TocItem[];
  currentChapter: string;
  depth?: number;
  onSelect: (href: string) => void;
}) {
  return (
    <ul className="space-y-0.5">
      {items.map((item) => {
        const active =
          Boolean(currentChapter) &&
          item.label.trim().toLowerCase() === currentChapter.trim().toLowerCase();
        return (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => item.href && onSelect(item.href)}
              style={{ paddingLeft: `${10 + depth * 12}px` }}
              className={cn(
                "relative flex w-full cursor-pointer items-center rounded-md py-1.5 pr-2.5 text-left text-[13px] leading-snug transition-colors",
                active
                  ? "bg-foreground/[0.06] font-medium text-foreground before:absolute before:top-1.5 before:bottom-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-[#2383e2]"
                  : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
              )}
            >
              <span className="truncate">{item.label}</span>
            </button>
            {item.subitems?.length ? (
              <TocTree
                items={item.subitems}
                currentChapter={currentChapter}
                depth={depth + 1}
                onSelect={onSelect}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function ReaderPage() {
  const { bookId = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const surfaceRef = useRef<ReaderSurfaceHandle>(null);

  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 800px)").matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 800px)");
    const listener = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, []);

  const activeRightPanel = useUiStore((s) => s.activeRightPanel);
  const toggleRightPanel = useUiStore((s) => s.toggleRightPanel);
  const setActiveRightPanel = useUiStore((s) => s.setActiveRightPanel);
  const tocOpen = useUiStore((s) => s.tocOpen);
  const toggleTocOpen = useUiStore((s) => s.toggleTocOpen);
  const mobileTocOpen = useUiStore((s) => s.mobileTocOpen);
  const setMobileTocOpen = useUiStore((s) => s.setMobileTocOpen);
  const mobileDrawerOpen = useUiStore((s) => s.mobileDrawerOpen);
  const setMobileDrawerOpen = useUiStore((s) => s.setMobileDrawerOpen);

  // Server queries
  const bookQuery = useBookQuery(bookId);
  const highlightsQuery = useHighlightsQuery(bookId);
  const discussionsQuery = useDiscussionsQuery(bookId);
  const sessionsQuery = useReadingSessionsQuery(bookId);
  const resourcesQuery = useBookResourcesQuery(bookId);
  const prefsQuery = usePreferencesQuery();
  const providersQuery = useAiProvidersQuery();
  const updatePrefs = useUpdatePreferencesMutation();

  const book = bookQuery.data;
  const highlights = highlightsQuery.data ?? [];
  const discussions = discussionsQuery.data ?? [];
  const sessions = sessionsQuery.data ?? [];
  const resources = resourcesQuery.data ?? [];
  const readerPrefs: ReaderPreferences =
    prefsQuery.data?.readerPreferences ?? DEFAULT_READER_PREFERENCES;

  // Ephemeral UI state
  const [liveProgress, setLiveProgress] = useState<ReaderLocationUpdate | null>(null);
  const [selection, setSelection] = useState<ReaderSelectionEvent | null>(null);
  const [clickedHighlight, setClickedHighlight] = useState<ReaderHighlightClickEvent | null>(null);
  const [commentDraft, setCommentDraft] = useState<{
    mode: "create" | "edit";
    targetSelection?: ReaderSelectionEvent;
    targetHighlight?: HighlightItem;
    text: string;
  } | null>(null);
  const [pendingQuote, setPendingQuote] = useState<ChatQuote | null>(null);

  // Debounced progress persistence
  const progressTimerRef = useRef<number | null>(null);
  const handleLocationChange = useCallback(
    (loc: ReaderLocationUpdate) => {
      setLiveProgress(loc);
      if (progressTimerRef.current) window.clearTimeout(progressTimerRef.current);
      progressTimerRef.current = window.setTimeout(() => {
        void api
          .updateBookProgress(bookId, {
            progress: loc.progress,
            currentCfi: loc.currentCfi ?? null,
            currentChapter: loc.currentChapter,
            currentPage: loc.currentPage ?? null,
            totalPages: loc.totalPages ?? null,
            locationUpdatedAt: Date.now(),
          })
          .then((updated) => {
            qc.setQueryData(queryKeys.book(bookId), updated);
            void qc.invalidateQueries({ queryKey: queryKeys.books });
          })
          .catch(() => undefined);
      }, 600);
    },
    [bookId, qc],
  );

  useEffect(() => {
    return () => {
      if (progressTimerRef.current) window.clearTimeout(progressTimerRef.current);
    };
  }, []);

  // Reading session duration tracker (persists every 60s and on unmount)
  useEffect(() => {
    if (!bookId) return;
    const sessionId = crypto.randomUUID();
    const startedAt = Date.now();

    const flush = () => {
      const endedAt = Date.now();
      const durationMs = endedAt - startedAt;
      if (durationMs < 15_000) return;
      void api
        .saveReadingSession(bookId, { id: sessionId, startedAt, endedAt, durationMs })
        .catch(() => undefined);
    };

    const interval = window.setInterval(flush, 60_000);
    return () => {
      window.clearInterval(interval);
      flush();
    };
  }, [bookId]);

  // Global keyboard shortcuts (when not typing in inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        (e.target as HTMLElement | null)?.isContentEditable
      ) {
        return;
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        void surfaceRef.current?.prev();
      } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        void surfaceRef.current?.next();
      } else if (e.key === "Escape") {
        setSelection(null);
        setClickedHighlight(null);
        setCommentDraft(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const createHighlightMutation = useMutation({
    mutationFn: (input: Parameters<typeof api.createHighlight>[1]) =>
      api.createHighlight(bookId, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.highlights(bookId) });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "保存高亮失败"),
  });

  const updateHighlightMutation = useMutation({
    mutationFn: ({ id, comment }: { id: string; comment: string | null }) =>
      api.updateHighlight(bookId, id, { comment }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.highlights(bookId) });
    },
  });

  const deleteHighlightMutation = useMutation({
    mutationFn: (id: string) => api.deleteHighlight(bookId, id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.highlights(bookId) });
      setClickedHighlight(null);
      toast.success("已取消高亮");
    },
  });

  const handleSaveComment = () => {
    if (!commentDraft) return;
    const text = commentDraft.text.trim();
    if (!text) return;
    if (commentDraft.mode === "create" && commentDraft.targetSelection) {
      const sel = commentDraft.targetSelection;
      createHighlightMutation.mutate(
        {
          kind: "comment",
          text: sel.text,
          cfi: sel.cfi,
          chapter: sel.chapter,
          page: sel.page ?? null,
          comment: text,
        },
        {
          onSuccess: () => {
            setCommentDraft(null);
            setSelection(null);
            surfaceRef.current?.clearSelection();
            toast.success("已保存评论");
          },
        },
      );
    } else if (commentDraft.mode === "edit" && commentDraft.targetHighlight) {
      updateHighlightMutation.mutate(
        { id: commentDraft.targetHighlight.id, comment: text },
        {
          onSuccess: () => {
            setCommentDraft(null);
            setClickedHighlight(null);
            toast.success("评论已更新");
          },
        },
      );
    }
  };

  const handleLookupTerm = async (sel: ReaderSelectionEvent) => {
    const providers = providersQuery.data ?? [];
    const aiPrefs = prefsQuery.data?.aiPreferences;
    const provider = providers.find((p) => p.id === aiPrefs?.providerId) ?? providers[0];
    const model =
      (aiPrefs?.model && provider?.models.includes(aiPrefs.model)
        ? aiPrefs.model
        : provider?.models[0]) ?? "";
    if (!provider || !model) {
      toast.error("请先在设置中配置 AI 模型以使用术语查词");
      return;
    }
    setSelection(null);
    surfaceRef.current?.clearSelection();
    toast.loading(`正在解析术语「${sel.text.slice(0, 18)}」…`, { id: "term-lookup" });
    try {
      const job = await api.startAiJob({
        bookId,
        providerId: provider.id,
        model,
        reasoningEffort: aiPrefs?.reasoningEffort ?? "auto",
        purpose: "term",
        termText: sel.text,
        termCfi: sel.cfi,
        termChapter: sel.chapter,
        termPage: sel.page,
        currentText: surfaceRef.current?.getCurrentVisibleText() ?? "",
      });
      api.subscribeAiJob(job.id, (snap) => {
        if (snap.status === "completed") {
          void qc.invalidateQueries({ queryKey: queryKeys.highlights(bookId) });
          toast.success("术语已收录到术语表", { id: "term-lookup" });
          setActiveRightPanel("glossary");
          if (isMobile) setMobileDrawerOpen(true);
        } else if (snap.status === "failed") {
          toast.error(snap.error || "术语解析失败", { id: "term-lookup" });
        }
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "术语解析失败", { id: "term-lookup" });
    }
  };

  const handlePreferencesChange = (patch: Partial<ReaderPreferences>) => {
    updatePrefs.mutate({ readerPreferences: patch });
  };

  const currentChapter = liveProgress?.currentChapter ?? book?.currentChapter ?? "";
  const currentPercent = Math.round(liveProgress?.progress ?? book?.progress ?? 0);

  const rightPanelContent = useMemo(() => {
    if (!book || !activeRightPanel) return null;
    if (activeRightPanel === "ai") {
      return (
        <AiChatPanel
          book={book}
          pendingQuote={pendingQuote}
          onClearQuote={() => setPendingQuote(null)}
          getCurrentVisibleText={() => surfaceRef.current?.getCurrentVisibleText() ?? ""}
        />
      );
    }
    if (
      activeRightPanel === "highlights" ||
      activeRightPanel === "comments" ||
      activeRightPanel === "glossary"
    ) {
      return (
        <AnnotationsPanel
          bookId={book.id}
          mode={activeRightPanel}
          highlights={highlights}
          onJumpToCfi={(cfi) => {
            void surfaceRef.current?.goTo(cfi);
            if (isMobile) setMobileDrawerOpen(false);
          }}
        />
      );
    }
    if (activeRightPanel === "discussions") {
      return (
        <DiscussionsPanel
          bookId={book.id}
          discussions={discussions}
          onJumpToCfi={(cfi) => {
            void surfaceRef.current?.goTo(cfi);
            if (isMobile) setMobileDrawerOpen(false);
          }}
        />
      );
    }
    if (activeRightPanel === "mindmap") {
      return (
        <MindMapPanel
          book={book}
          onJumpToTarget={(target) => {
            void surfaceRef.current?.goTo(target);
            if (isMobile) setMobileDrawerOpen(false);
          }}
        />
      );
    }
    if (activeRightPanel === "resources") {
      return <ResourcesPanel bookId={book.id} resources={resources} />;
    }
    if (activeRightPanel === "search") {
      return (
        <SearchPanel
          bookId={book.id}
          onJumpToTarget={(target) => {
            void surfaceRef.current?.goTo(target);
            if (isMobile) setMobileDrawerOpen(false);
          }}
        />
      );
    }
    return <TrajectoryPanel sessions={sessions} />;
  }, [
    book,
    activeRightPanel,
    pendingQuote,
    highlights,
    discussions,
    resources,
    sessions,
    isMobile,
    setMobileDrawerOpen,
  ]);

  if (bookQuery.isLoading) {
    return (
      <div className="flex h-full items-center justify-center bg-background p-8">
        <div className="w-64 space-y-3">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    );
  }

  if (bookQuery.isError || !book) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-background p-6 text-center">
        <p className="text-sm font-medium">找不到该书籍或已删除</p>
        <Button variant="outline" size="sm" onClick={() => navigate("/")}>
          返回书架
        </Button>
      </div>
    );
  }

  const readerCore = (
    <div className="flex h-full min-w-0 flex-col overflow-hidden bg-background">
      {/* Top Reader Bar (44px desktop / 52px mobile) */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-sidebar/60 px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Button
            variant="ghost"
            size="icon-sm"
            title="返回书架"
            aria-label="返回书架"
            onClick={() => navigate("/")}
          >
            <ArrowLeft className="size-4" />
          </Button>
          {!isMobile && (
            <Button
              variant="ghost"
              size="icon-sm"
              title={tocOpen ? "收起目录" : "展开目录"}
              aria-label={tocOpen ? "收起目录" : "展开目录"}
              onClick={toggleTocOpen}
            >
              <PanelLeft className="size-4" />
            </Button>
          )}
          <span className="truncate text-[13.5px] font-medium text-foreground">{book.title}</span>
          {currentChapter && (
            <span className="hidden truncate text-xs text-muted-foreground sm:inline">
              · {currentChapter}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="text-xs tabular-nums text-muted-foreground">{currentPercent}%</span>
          <ReaderSettingsPopover preferences={readerPrefs} onChange={handlePreferencesChange} />
        </div>
      </header>

      {/* Main Surface */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {book.kind === "demo" ? (
          <DemoBookSurface
            ref={surfaceRef}
            book={book}
            preferences={readerPrefs}
            onLocationChange={handleLocationChange}
            onSelectText={(sel) => {
              setSelection(sel);
              if (sel) setClickedHighlight(null);
            }}
          />
        ) : (
          <EpubReaderSurface
            ref={surfaceRef}
            book={book}
            preferences={readerPrefs}
            highlights={highlights}
            compactLayout={isMobile}
            onLocationChange={handleLocationChange}
            onTocResolved={(toc) => {
              void api.updateBook(book.id, { toc }).then((updated) => {
                qc.setQueryData(queryKeys.book(book.id), updated);
              });
            }}
            onSelectText={(sel) => {
              setSelection(sel);
              if (sel) setClickedHighlight(null);
            }}
            onClickHighlight={(evt) => {
              setClickedHighlight(evt);
              setSelection(null);
            }}
          />
        )}

        {/* Desktop Subtle Prev/Next Footer Controls */}
        {!isMobile && (
          <div className="pointer-events-none absolute right-4 bottom-3 left-4 flex items-center justify-between">
            <Button
              variant="secondary"
              size="icon-sm"
              className="pointer-events-auto opacity-75 shadow-xs hover:opacity-100"
              title="上一页 (←)"
              aria-label="上一页"
              onClick={() => void surfaceRef.current?.prev()}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              variant="secondary"
              size="icon-sm"
              className="pointer-events-auto opacity-75 shadow-xs hover:opacity-100"
              title="下一页 (→)"
              aria-label="下一页"
              onClick={() => void surfaceRef.current?.next()}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        )}
      </div>

      {/* Mobile 4-button Reading Toolbar */}
      {isMobile && (
        <div className="safe-pb grid h-14 shrink-0 grid-cols-4 border-t border-border bg-sidebar/95">
          <button
            type="button"
            onClick={() => setMobileTocOpen(true)}
            className="flex cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] text-muted-foreground active:text-foreground"
          >
            <List className="size-[19px]" />
            <span>目录</span>
          </button>
          <button
            type="button"
            onClick={() => void surfaceRef.current?.prev()}
            className="flex cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] text-muted-foreground active:text-foreground"
          >
            <ChevronLeft className="size-[19px]" />
            <span>上一页</span>
          </button>
          <button
            type="button"
            onClick={() => void surfaceRef.current?.next()}
            className="flex cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] text-muted-foreground active:text-foreground"
          >
            <ChevronRight className="size-[19px]" />
            <span>下一页</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!activeRightPanel) setActiveRightPanel("ai");
              setMobileDrawerOpen(true);
            }}
            className="flex cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] text-muted-foreground active:text-foreground"
          >
            <Sparkles className="size-[19px]" />
            <span>助手</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-background">
      {/* Desktop Resizable 3-pane Workbench */}
      {!isMobile ? (
        <>
          <PanelGroup direction="horizontal" className="min-w-0 flex-1">
            {tocOpen && (
              <>
                <Panel defaultSize={18} minSize={12} maxSize={28} order={1}>
                  <aside className="flex h-full flex-col border-r border-border bg-sidebar/40">
                    <div className="flex h-11 shrink-0 items-center border-b border-border px-3">
                      <span className="text-[13px] font-medium text-foreground">目录</span>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto p-2">
                      {book.toc.length === 0 ? (
                        <p className="p-4 text-center text-xs text-muted-foreground">暂无目录</p>
                      ) : (
                        <TocTree
                          items={book.toc}
                          currentChapter={currentChapter}
                          onSelect={(href) => void surfaceRef.current?.goTo(href)}
                        />
                      )}
                    </div>
                  </aside>
                </Panel>
                <PanelResizeHandle className="w-[3px] cursor-col-resize bg-transparent transition-colors hover:bg-foreground/15" />
              </>
            )}

            <Panel minSize={35} order={2}>
              {readerCore}
            </Panel>

            {activeRightPanel && (
              <>
                <PanelResizeHandle className="w-[3px] cursor-col-resize bg-transparent transition-colors hover:bg-foreground/15" />
                <Panel defaultSize={28} minSize={20} maxSize={48} order={3}>
                  <div className="h-full border-l border-border">{rightPanelContent}</div>
                </Panel>
              </>
            )}
          </PanelGroup>

          {/* Fixed 52px Right Activity Bar */}
          <aside className="flex w-[52px] shrink-0 flex-col items-center gap-1 border-l border-border bg-sidebar p-1">
            {ACTIVITY_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeRightPanel === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleRightPanel(item.id)}
                  className={cn(
                    "flex size-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md transition-colors",
                    active
                      ? "bg-[#2383e2]/10 text-[#2383e2] dark:bg-blue-400/15 dark:text-blue-400"
                      : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                  )}
                >
                  <Icon className="size-[17px]" />
                  <span className="text-[10px] leading-none">{item.label}</span>
                </button>
              );
            })}
          </aside>
        </>
      ) : (
        <>
          <div className="min-w-0 flex-1">{readerCore}</div>

          {/* Mobile TOC Slide-over */}
          {mobileTocOpen && (
            <div
              className="fixed inset-0 z-40 flex bg-black/40"
              onClick={() => setMobileTocOpen(false)}
            >
              <aside
                className="flex h-full w-[min(85vw,320px)] flex-col bg-background shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex h-12 shrink-0 items-center border-b border-border px-4">
                  <span className="text-sm font-medium">目录</span>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
                  <TocTree
                    items={book.toc}
                    currentChapter={currentChapter}
                    onSelect={(href) => {
                      void surfaceRef.current?.goTo(href);
                      setMobileTocOpen(false);
                    }}
                  />
                </div>
              </aside>
            </div>
          )}

          {/* Mobile Bottom Sheet for Right Panels */}
          {mobileDrawerOpen && (
            <div
              className="fixed inset-0 z-40 flex flex-col justify-end bg-black/40"
              onClick={() => setMobileDrawerOpen(false)}
            >
              <div
                className="safe-pb flex h-[88dvh] flex-col overflow-hidden rounded-t-[20px] bg-background shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex justify-center py-2">
                  <div className="h-1 w-9 rounded-full bg-border" />
                </div>
                <div className="min-h-0 flex-1 overflow-hidden">{rightPanelContent}</div>
                <div className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto border-t border-border bg-sidebar px-2 py-1.5">
                  {ACTIVITY_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = activeRightPanel === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveRightPanel(item.id)}
                        className={cn(
                          "flex min-w-[52px] shrink-0 cursor-pointer flex-col items-center gap-0.5 rounded-md py-1.5 text-[10px]",
                          active
                            ? "bg-[#2383e2]/10 text-[#2383e2] dark:text-blue-400"
                            : "text-muted-foreground",
                        )}
                      >
                        <Icon className="size-4" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Selection Floating Toolbar */}
      {selection && !commentDraft && (
        <div
          className="fixed z-30 flex items-center gap-0.5 rounded-[10px] bg-popover p-1 text-popover-foreground ring-1 ring-black/[0.08] shadow-[0_12px_32px_-4px_rgba(15,15,15,0.16)] dark:ring-white/[0.1]"
          style={{
            left: Math.min(window.innerWidth - 280, Math.max(12, selection.rect.left)),
            top: Math.max(54, selection.rect.top - 46),
          }}
        >
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              setPendingQuote({ text: selection.text, chapter: selection.chapter });
              setActiveRightPanel("ai");
              if (isMobile) setMobileDrawerOpen(true);
              setSelection(null);
              surfaceRef.current?.clearSelection();
            }}
          >
            <Bot className="size-3.5" />
            提问
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              createHighlightMutation.mutate(
                {
                  kind: "highlight",
                  text: selection.text,
                  cfi: selection.cfi,
                  chapter: selection.chapter,
                  page: selection.page ?? null,
                },
                {
                  onSuccess: () => {
                    setSelection(null);
                    surfaceRef.current?.clearSelection();
                    toast.success("已添加高亮");
                  },
                },
              );
            }}
          >
            <Highlighter className="size-3.5" />
            高亮
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={() =>
              setCommentDraft({ mode: "create", targetSelection: selection, text: "" })
            }
          >
            <MessageSquare className="size-3.5" />
            评论
          </Button>
          <Button variant="ghost" size="xs" onClick={() => void handleLookupTerm(selection)}>
            <BookMarked className="size-3.5" />
            查词
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="复制"
            onClick={() => {
              void navigator.clipboard.writeText(selection.text);
              setSelection(null);
              surfaceRef.current?.clearSelection();
              toast.success("已复制");
            }}
          >
            <Copy className="size-3.5" />
          </Button>
        </div>
      )}

      {/* Existing Highlight Click Toolbar */}
      {clickedHighlight && !commentDraft && (
        <div
          className="fixed z-30 flex items-center gap-0.5 rounded-[10px] bg-popover p-1 text-popover-foreground ring-1 ring-black/[0.08] shadow-[0_12px_32px_-4px_rgba(15,15,15,0.16)] dark:ring-white/[0.1]"
          style={{
            left: Math.min(window.innerWidth - 260, Math.max(12, clickedHighlight.rect.left)),
            top: Math.max(54, clickedHighlight.rect.top - 46),
          }}
        >
          <Button
            variant="ghost"
            size="xs"
            onClick={() =>
              setCommentDraft({
                mode: "edit",
                targetHighlight: clickedHighlight.highlight,
                text: clickedHighlight.highlight.comment ?? "",
              })
            }
          >
            <MessageSquare className="size-3.5" />
            {clickedHighlight.highlight.comment ? "编辑评论" : "添加评论"}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              setActiveRightPanel(
                clickedHighlight.highlight.kind === "comment" ? "comments" : "highlights",
              );
              if (isMobile) setMobileDrawerOpen(true);
              setClickedHighlight(null);
            }}
          >
            在高亮中查看
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="text-destructive hover:text-destructive"
            onClick={() => deleteHighlightMutation.mutate(clickedHighlight.highlight.id)}
          >
            <Trash2 className="size-3.5" />
            取消高亮
          </Button>
        </div>
      )}

      {/* Inline Floating Comment Composer */}
      {commentDraft && (
        <div
          className="fixed z-35 w-[min(320px,calc(100vw-24px))] rounded-[10px] bg-popover p-3 text-popover-foreground ring-1 ring-black/[0.08] shadow-[0_12px_32px_-4px_rgba(15,15,15,0.18)] dark:ring-white/[0.1]"
          style={{
            left: Math.min(
              window.innerWidth - 336,
              Math.max(
                12,
                commentDraft.targetSelection?.rect.left ??
                  commentDraft.targetHighlight
                  ? (clickedHighlight?.rect.left ?? 24)
                  : 24,
              ),
            ),
            top: Math.min(
              window.innerHeight - 200,
              Math.max(
                60,
                (commentDraft.targetSelection?.rect.top ?? clickedHighlight?.rect.top ?? 120) + 28,
              ),
            ),
          }}
        >
          <p className="mb-1.5 line-clamp-2 border-l-2 border-[#2383e2]/50 pl-2 text-xs text-muted-foreground">
            {commentDraft.targetSelection?.text ?? commentDraft.targetHighlight?.text}
          </p>
          <Textarea
            autoFocus
            value={commentDraft.text}
            onChange={(e) => setCommentDraft({ ...commentDraft, text: e.target.value })}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                handleSaveComment();
              } else if (e.key === "Escape") {
                setCommentDraft(null);
              }
            }}
            placeholder="写下你的想法与评论…"
            className="min-h-[76px] text-xs"
          />
          <div className="mt-2 flex justify-end gap-1.5">
            <Button variant="ghost" size="xs" onClick={() => setCommentDraft(null)}>
              取消
            </Button>
            <Button
              variant="accent"
              size="xs"
              title="Cmd/Ctrl + Enter 保存"
              disabled={!commentDraft.text.trim()}
              onClick={handleSaveComment}
            >
              保存
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
