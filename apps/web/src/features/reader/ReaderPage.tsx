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
  ChevronLeft,
  ChevronRight,
  Copy,
  Highlighter,
  Keyboard,
  List,
  MessageSquare,
  PanelLeft,
  PanelRight,
  Search,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { BookCover } from "@/components/BookCover";
import { MarkdownContent } from "@/components/MarkdownContent";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useHistoryDismiss } from "@/hooks/useHistoryDismiss";
import { usePresence, useValuePresence } from "@/hooks/usePresence";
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
import { resolveReaderStyle } from "@/lib/reader-themes";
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

type StudioGroup = "ai" | "annotations" | "notes" | "more";

function groupForTab(tab: ReaderRightPanelTab | null): StudioGroup {
  if (!tab || tab === "ai") return "ai";
  if (tab === "highlights" || tab === "comments" || tab === "glossary") return "annotations";
  if (tab === "discussions" || tab === "mindmap" || tab === "resources") return "notes";
  return "more";
}

function TocTree({
  items,
  currentChapter,
  filter,
  depth = 0,
  onSelect,
}: {
  items: TocItem[];
  currentChapter: string;
  filter: string;
  depth?: number;
  onSelect: (href: string) => void;
}) {
  const q = filter.trim().toLowerCase();
  return (
    <ul className="space-y-0.5">
      {items.map((item) => {
        const subMatch = item.subitems?.length
          ? JSON.stringify(item.subitems).toLowerCase().includes(q)
          : false;
        const selfMatch = !q || item.label.toLowerCase().includes(q);
        if (!selfMatch && !subMatch) return null;

        const active =
          Boolean(currentChapter) &&
          item.label.trim().toLowerCase() === currentChapter.trim().toLowerCase();
        return (
          <li key={item.id}>
            <button
              type="button"
              data-active-toc={active ? "true" : undefined}
              onClick={() => item.href && onSelect(item.href)}
              style={{ paddingLeft: `${12 + depth * 14}px` }}
              className={cn(
                "relative flex w-full cursor-pointer items-center rounded-md py-2 pr-3 text-left text-[13px] leading-snug transition-colors",
                active
                  ? "bg-foreground/[0.06] font-medium text-foreground before:absolute before:top-2 before:bottom-2 before:left-0 before:w-[2.5px] before:rounded-full before:bg-editorial-amber"
                  : "text-muted-foreground hover:bg-foreground/[0.035] hover:text-foreground",
              )}
            >
              <span className="truncate">{item.label}</span>
            </button>
            {item.subitems?.length ? (
              <TocTree
                items={item.subitems}
                currentChapter={currentChapter}
                filter={filter}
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

  // Mobile immersive chrome toggle (starts hidden so bottom bar never obscures text; tap center or footer to toggle)
  const [mobileChromeVisible, setMobileChromeVisible] = useState(false);
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [tocFilter, setTocFilter] = useState("");
  const desktopTocScrollRef = useRef<HTMLDivElement>(null);
  const mobileTocScrollRef = useRef<HTMLDivElement>(null);

  // Mobile studio bottom sheet drag-to-dismiss state
  const [sheetDragY, setSheetDragY] = useState(0);
  const sheetDragStartRef = useRef<number | null>(null);

  // Scrubber preview state
  const [scrubPercent, setScrubPercent] = useState<number | null>(null);

  // Jump-back location stack (return to previous spot after jumping via TOC/search/highlight/scrubber)
  const [jumpBack, setJumpBack] = useState<{
    cfi?: string;
    progress: number;
    chapter: string;
  } | null>(null);
  const jumpBackTimerRef = useRef<number | null>(null);

  // Queries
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
  const resolvedStyle = resolveReaderStyle(readerPrefs);

  // Ephemeral states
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

  // Reset mobile chrome hidden when switching books so text is immediately unobstructed
  useEffect(() => {
    if (!isMobile) return;
    setMobileChromeVisible(false);
  }, [bookId, isMobile]);

  // Ensure book-opening overlay finishes promptly if book metadata fails to load
  useEffect(() => {
    if (bookQuery.isError || (!bookQuery.isLoading && !book)) {
      useUiStore.getState().markOpeningBookReady(bookId);
    }
  }, [book, bookId, bookQuery.isError, bookQuery.isLoading]);

  // Cache current book visual snapshot so exiting (by button or gesture back) can fold & dock back to bookshelf
  useEffect(() => {
    if (!book) return;
    useUiStore.getState().setActiveBookSnapshot({
      bookId: book.id,
      title: book.title,
      author: book.author,
      coverSrc: book.coverDataUrl || book.coverUrl || undefined,
      paperColor: resolvedStyle.paperColor,
      textColor: resolvedStyle.textColor,
      isDark: resolvedStyle.isDark,
    });
  }, [
    book,
    resolvedStyle.isDark,
    resolvedStyle.paperColor,
    resolvedStyle.textColor,
  ]);

  const handleReturnToShelf = useCallback(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!book || reducedMotion) {
      navigate("/");
      return;
    }
    setMobileChromeVisible(false);
    setSelection(null);
    setClickedHighlight(null);
    setCommentDraft(null);
    useUiStore.getState().setClosingBook({
      bookId: book.id,
      title: book.title,
      author: book.author,
      coverSrc: book.coverDataUrl || book.coverUrl || undefined,
      paperColor: resolvedStyle.paperColor,
      textColor: resolvedStyle.textColor,
      isDark: resolvedStyle.isDark,
      startedAt: Date.now(),
      alreadyOnShelf: false,
    });
  }, [
    book,
    navigate,
    resolvedStyle.isDark,
    resolvedStyle.paperColor,
    resolvedStyle.textColor,
  ]);

  // Intercept mobile edge swipe-back / system Back to dismiss open overlays before navigating to bookshelf
  useHistoryDismiss(mobileTocOpen, () => setMobileTocOpen(false));
  useHistoryDismiss(mobileDrawerOpen, () => {
    setSheetDragY(0);
    setMobileDrawerOpen(false);
  });
  useHistoryDismiss(Boolean(commentDraft), () => setCommentDraft(null));
  useHistoryDismiss(Boolean(clickedHighlight), () => setClickedHighlight(null));
  useHistoryDismiss(isMobile && Boolean(selection), () => {
    setSelection(null);
    surfaceRef.current?.clearSelection();
  });

  // Smoothly scroll active chapter into center when TOC opens
  useEffect(() => {
    if (!tocOpen && !mobileTocOpen) return;
    const timer = window.setTimeout(() => {
      const container = mobileTocOpen ? mobileTocScrollRef.current : desktopTocScrollRef.current;
      container
        ?.querySelector<HTMLElement>('[data-active-toc="true"]')
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [tocOpen, mobileTocOpen]);

  // Debounced progress persistence
  const progressTimerRef = useRef<number | null>(null);
  const lastLocationCfiRef = useRef<string | undefined>(undefined);
  const handleLocationChange = useCallback(
    (loc: ReaderLocationUpdate) => {
      if (lastLocationCfiRef.current && loc.currentCfi && loc.currentCfi !== lastLocationCfiRef.current) {
        if (isMobile) setMobileChromeVisible(false);
      }
      lastLocationCfiRef.current = loc.currentCfi;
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
    [bookId, isMobile, qc],
  );

  useEffect(() => {
    return () => {
      if (progressTimerRef.current) window.clearTimeout(progressTimerRef.current);
      if (jumpBackTimerRef.current) window.clearTimeout(jumpBackTimerRef.current);
    };
  }, []);

  const jumpWithReturn = useCallback(
    (target: string | number | { fraction: number }) => {
      const prevCfi = liveProgress?.currentCfi ?? book?.currentCfi ?? undefined;
      const prevProgress = Math.round(liveProgress?.progress ?? book?.progress ?? 0);
      const prevChapter = liveProgress?.currentChapter ?? book?.currentChapter ?? "";
      if (prevCfi || prevProgress > 0) {
        setJumpBack({ cfi: prevCfi, progress: prevProgress, chapter: prevChapter });
        if (jumpBackTimerRef.current) window.clearTimeout(jumpBackTimerRef.current);
        jumpBackTimerRef.current = window.setTimeout(() => setJumpBack(null), 10_000);
      }
      void surfaceRef.current?.goTo(target);
    },
    [book?.currentCfi, book?.currentChapter, book?.progress, liveProgress],
  );

  // Reading duration tracker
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

  // Full keyboard shortcuts for fluent desktop reading
  const readerPrefsRef = useRef(readerPrefs);
  readerPrefsRef.current = readerPrefs;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        (e.target as HTMLElement | null)?.isContentEditable;

      // Cmd/Ctrl + F opens in-book search even outside inputs
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setActiveRightPanel("search");
        if (isMobile) setMobileDrawerOpen(true);
        return;
      }

      if (inInput) return;

      if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        void surfaceRef.current?.prev();
      } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        void surfaceRef.current?.next();
      } else if (e.key === " ") {
        e.preventDefault();
        if (e.shiftKey) void surfaceRef.current?.prev();
        else void surfaceRef.current?.next();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === "t") {
          e.preventDefault();
          if (isMobile) setMobileTocOpen(!mobileTocOpen);
          else toggleTocOpen();
        } else if (lower === "a") {
          e.preventDefault();
          if (isMobile) {
            setActiveRightPanel("ai");
            setMobileDrawerOpen(!mobileDrawerOpen);
          } else {
            toggleRightPanel("ai");
          }
        } else if (e.key === "/") {
          e.preventDefault();
          setActiveRightPanel("search");
          if (isMobile) setMobileDrawerOpen(true);
        } else if (e.key === "[") {
          e.preventDefault();
          const nextSize = Math.max(13, (readerPrefsRef.current.fontSize ?? 17) - 1);
          updatePrefs.mutate({ readerPreferences: { fontSize: nextSize } });
          toast(`字号 ${nextSize}px`, { id: "reader-font-size", duration: 1200 });
        } else if (e.key === "]") {
          e.preventDefault();
          const nextSize = Math.min(28, (readerPrefsRef.current.fontSize ?? 17) + 1);
          updatePrefs.mutate({ readerPreferences: { fontSize: nextSize } });
          toast(`字号 ${nextSize}px`, { id: "reader-font-size", duration: 1200 });
        } else if (e.key === "?") {
          e.preventDefault();
          setShortcutsOpen((v) => !v);
        } else if (e.key === "Escape") {
          setSelection(null);
          setClickedHighlight(null);
          setCommentDraft(null);
          setShortcutsOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isMobile,
    mobileDrawerOpen,
    mobileTocOpen,
    setActiveRightPanel,
    setMobileDrawerOpen,
    setMobileTocOpen,
    toggleRightPanel,
    toggleTocOpen,
    updatePrefs,
  ]);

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
          toast.success("术语已收录到批注 · 术语表", { id: "term-lookup" });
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
  const currentTab: ReaderRightPanelTab = activeRightPanel ?? "ai";
  const activeGroup = groupForTab(currentTab);

  // Smooth enter & exit transitions for all overlays, drawers, and floating sheets
  const mobileTocPresence = usePresence(mobileTocOpen, 240);
  const mobileDrawerPresence = usePresence(mobileDrawerOpen, 240);
  const jumpBackPresence = useValuePresence(
    jumpBack && !selection && !commentDraft ? jumpBack : null,
    180,
  );
  const selectionPresence = useValuePresence(
    selection && !commentDraft ? selection : null,
    180,
  );
  const clickedHighlightPresence = useValuePresence(
    clickedHighlight && !commentDraft ? clickedHighlight : null,
    180,
  );
  const commentDraftPresence = useValuePresence(commentDraft, 200);

  // Reset drag offset once bottom sheet finishes closing
  useEffect(() => {
    if (!mobileDrawerPresence.mounted) {
      setSheetDragY(0);
    }
  }, [mobileDrawerPresence.mounted]);

  // Studio Drawer Body (shared cleanly between desktop docked panel and mobile Bottom Sheet)
  const studioDrawerContent = useMemo(() => {
    if (!book) return null;

    const selectGroup = (group: StudioGroup) => {
      if (group === "ai") setActiveRightPanel("ai");
      else if (group === "annotations") setActiveRightPanel("highlights");
      else if (group === "notes") setActiveRightPanel("discussions");
      else setActiveRightPanel("search");
    };

    return (
      <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
        {/* Top 4-Dimension Segmented Studio Header */}
        <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border/65 px-3">
          <div className="flex items-center gap-4">
            {(
              [
                { id: "ai", label: "伴读" },
                { id: "annotations", label: "批注", count: highlights.length },
                { id: "notes", label: "笔记", count: discussions.length },
                { id: "more", label: "工具" },
              ] as const
            ).map((g) => {
              const active = activeGroup === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => selectGroup(g.id)}
                  className={cn(
                    "relative flex h-11 cursor-pointer items-center gap-1 text-[13px] transition-colors",
                    active
                      ? "font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{g.label}</span>
                  {"count" in g && g.count > 0 && (
                    <span className="text-[10.5px] tabular-nums opacity-60">{g.count}</span>
                  )}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-foreground" />
                  )}
                </button>
              );
            })}
          </div>

          {!isMobile && (
            <button
              type="button"
              title="收起工作台"
              aria-label="收起工作台"
              onClick={() => setActiveRightPanel(null)}
              className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        {/* Optional Sub-Tabs for Grouped Dimensions */}
        {activeGroup === "annotations" && (
          <div className="flex shrink-0 items-center gap-1 border-b border-border/50 px-3 py-1.5">
            {(
              [
                { id: "highlights", label: "高亮" },
                { id: "comments", label: "评论" },
                { id: "glossary", label: "术语" },
              ] as const
            ).map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setActiveRightPanel(sub.id)}
                className={cn(
                  "h-7 cursor-pointer rounded-full px-3 text-xs transition-colors",
                  currentTab === sub.id
                    ? "bg-foreground text-background font-medium"
                    : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                )}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}

        {activeGroup === "notes" && (
          <div className="flex shrink-0 items-center gap-1 border-b border-border/50 px-3 py-1.5">
            {(
              [
                { id: "discussions", label: "讨论" },
                { id: "mindmap", label: "导图" },
                { id: "resources", label: "图示" },
              ] as const
            ).map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setActiveRightPanel(sub.id)}
                className={cn(
                  "h-7 cursor-pointer rounded-full px-3 text-xs transition-colors",
                  currentTab === sub.id
                    ? "bg-foreground text-background font-medium"
                    : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                )}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}

        {activeGroup === "more" && (
          <div className="flex shrink-0 items-center gap-1 border-b border-border/50 px-3 py-1.5">
            {(
              [
                { id: "search", label: "全书检索" },
                { id: "trajectory", label: "阅读轨迹" },
              ] as const
            ).map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setActiveRightPanel(sub.id)}
                className={cn(
                  "h-7 cursor-pointer rounded-full px-3 text-xs transition-colors",
                  currentTab === sub.id
                    ? "bg-foreground text-background font-medium"
                    : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                )}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}

        {/* Active Panel Content */}
        <div className="min-h-0 flex-1 overflow-hidden">
          {currentTab === "ai" && (
            <AiChatPanel
              book={book}
              pendingQuote={pendingQuote}
              onClearQuote={() => setPendingQuote(null)}
              getCurrentVisibleText={() => surfaceRef.current?.getCurrentVisibleText() ?? ""}
            />
          )}
          {(currentTab === "highlights" ||
            currentTab === "comments" ||
            currentTab === "glossary") && (
            <AnnotationsPanel
              book={book}
              mode={currentTab}
              highlights={highlights}
              discussions={discussions}
              onJumpToCfi={(cfi) => {
                jumpWithReturn(cfi);
                if (isMobile) setMobileDrawerOpen(false);
              }}
            />
          )}
          {currentTab === "discussions" && (
            <DiscussionsPanel
              bookId={book.id}
              discussions={discussions}
              onJumpToCfi={(cfi) => {
                jumpWithReturn(cfi);
                if (isMobile) setMobileDrawerOpen(false);
              }}
            />
          )}
          {currentTab === "mindmap" && (
            <MindMapPanel
              book={book}
              currentChapter={currentChapter}
              onJumpToTarget={(target) => {
                jumpWithReturn(target);
                if (isMobile) setMobileDrawerOpen(false);
              }}
            />
          )}
          {currentTab === "resources" && <ResourcesPanel bookId={book.id} resources={resources} />}
          {currentTab === "search" && (
            <SearchPanel
              bookId={book.id}
              onJumpToTarget={(target) => {
                jumpWithReturn(target);
                if (isMobile) setMobileDrawerOpen(false);
              }}
            />
          )}
          {currentTab === "trajectory" && <TrajectoryPanel sessions={sessions} />}
        </div>
      </div>
    );
  }, [
    book,
    activeGroup,
    currentTab,
    currentChapter,
    pendingQuote,
    highlights,
    discussions,
    resources,
    sessions,
    isMobile,
    jumpWithReturn,
    setActiveRightPanel,
    setMobileDrawerOpen,
  ]);

  if (bookQuery.isLoading) {
    return (
      <div
        className="h-full w-full"
        style={{ backgroundColor: resolvedStyle.paperColor }}
      />
    );
  }

  if (bookQuery.isError || !book) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-background p-6 text-center">
        <p className="font-editorial-serif text-base font-medium">找不到该书籍或已删除</p>
        <Button variant="outline" size="sm" onClick={() => navigate("/")}>
          返回书架
        </Button>
      </div>
    );
  }

  // Seamless paper-integrated header style
  const paperChromeStyle = {
    backgroundColor: resolvedStyle.paperColor,
    color: resolvedStyle.textColor,
    borderColor: resolvedStyle.isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.07)",
  };

  const readerCanvas = (
    <div
      className="relative flex h-full min-w-0 flex-col overflow-hidden"
      style={{
        backgroundColor: resolvedStyle.paperColor,
        color: resolvedStyle.textColor,
        paddingTop: isMobile ? "env(safe-area-inset-top, 0px)" : undefined,
        paddingLeft: isMobile ? "env(safe-area-inset-left, 0px)" : undefined,
        paddingRight: isMobile ? "env(safe-area-inset-right, 0px)" : undefined,
      }}
    >
      {/* Desktop Paper-Blended Minimal Top Bar */}
      {!isMobile && (
        <header
          style={paperChromeStyle}
          className="flex h-11 shrink-0 items-center justify-between gap-3 border-b px-3 transition-colors"
        >
          <div className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              title="返回书架"
              aria-label="返回书架"
              onClick={handleReturnToShelf}
              className="flex size-8 cursor-pointer items-center justify-center rounded-md opacity-70 transition-all hover:bg-current/8 hover:opacity-100"
            >
              <ArrowLeft className="size-4" />
            </button>
            <button
              type="button"
              title={tocOpen ? "收起目录" : "展开目录"}
              aria-label={tocOpen ? "收起目录" : "展开目录"}
              onClick={toggleTocOpen}
              className={cn(
                "flex size-8 cursor-pointer items-center justify-center rounded-md transition-all hover:bg-current/8",
                tocOpen ? "opacity-100 bg-current/8" : "opacity-70 hover:opacity-100",
              )}
            >
              <PanelLeft className="size-4" />
            </button>
            <span className="ml-1.5 truncate font-editorial-serif text-[14px] font-medium">
              {book.title}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <ReaderSettingsPopover
              preferences={readerPrefs}
              onChange={handlePreferencesChange}
              triggerClassName="opacity-75 hover:opacity-100"
            />
            <button
              type="button"
              title="全书检索 (⌘F)"
              aria-label="全书检索"
              onClick={() => setActiveRightPanel("search")}
              className="flex size-8 cursor-pointer items-center justify-center rounded-md opacity-70 transition-all hover:bg-current/8 hover:opacity-100"
            >
              <Search className="size-4" />
            </button>
            <button
              type="button"
              title="快捷键 (?)"
              aria-label="快捷键"
              onClick={() => setShortcutsOpen(true)}
              className="flex size-8 cursor-pointer items-center justify-center rounded-md opacity-60 transition-all hover:bg-current/8 hover:opacity-100"
            >
              <Keyboard className="size-4" />
            </button>
            <button
              type="button"
              title={activeRightPanel ? "收起伴读工作台" : "打开伴读与批注"}
              aria-label="伴读与批注"
              onClick={() => toggleRightPanel()}
              className={cn(
                "flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-all hover:bg-current/8",
                activeRightPanel ? "opacity-100 bg-current/8" : "opacity-75 hover:opacity-100",
              )}
            >
              <PanelRight className="size-4" />
              <span>伴读</span>
            </button>
          </div>
        </header>
      )}

      {/* Mobile Floating Top Bar (tap center or footer to toggle) */}
      {isMobile && (
        <header
          style={paperChromeStyle}
          className={cn(
            "fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-2 border-b pt-[calc(0.5rem+env(safe-area-inset-top,0px))] pb-2 pl-[max(0.625rem,env(safe-area-inset-left,0px))] pr-[max(0.625rem,env(safe-area-inset-right,0px))] backdrop-blur-md transition-all duration-200",
            mobileChromeVisible
              ? "translate-y-0 opacity-100"
              : "pointer-events-none -translate-y-full opacity-0",
          )}
        >
          <button
            type="button"
            aria-label="返回书架"
            onClick={handleReturnToShelf}
            className="flex size-10 cursor-pointer items-center justify-center rounded-full hover:bg-current/8"
          >
            <ArrowLeft className="size-5" />
          </button>
          <span className="min-w-0 flex-1 truncate text-center font-editorial-serif text-[14.5px] font-medium">
            {book.title}
          </span>
          <button
            type="button"
            aria-label="全书检索"
            onClick={() => {
              setActiveRightPanel("search");
              setMobileDrawerOpen(true);
            }}
            className="flex size-10 cursor-pointer items-center justify-center rounded-full hover:bg-current/8"
          >
            <Search className="size-[19px]" />
          </button>
        </header>
      )}

      {/* Main Reading Canvas */}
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
            onTapZone={(zone) => {
              if (zone === "left") {
                setMobileChromeVisible(false);
                void surfaceRef.current?.prev();
              } else if (zone === "right") {
                setMobileChromeVisible(false);
                void surfaceRef.current?.next();
              } else {
                setMobileChromeVisible((v) => !v);
              }
            }}
          />
        )}

        {/* Desktop Invisible Edge Hover Page-Turn Zones (zero visual clutter at rest) */}
        {!isMobile && (
          <>
            <button
              type="button"
              aria-label="上一页"
              title="上一页 (←)"
              onClick={() => void surfaceRef.current?.prev()}
              className="group absolute inset-y-8 left-0 z-10 flex w-14 cursor-pointer items-center justify-center opacity-0 transition-opacity duration-200 hover:opacity-100 focus-visible:opacity-100"
            >
              <span className="flex size-9 items-center justify-center rounded-full bg-current/8 backdrop-blur-xs">
                <ChevronLeft className="size-4" />
              </span>
            </button>
            <button
              type="button"
              aria-label="下一页"
              title="下一页 (→)"
              onClick={() => void surfaceRef.current?.next()}
              className="group absolute inset-y-8 right-0 z-10 flex w-14 cursor-pointer items-center justify-center opacity-0 transition-opacity duration-200 hover:opacity-100 focus-visible:opacity-100"
            >
              <span className="flex size-9 items-center justify-center rounded-full bg-current/8 backdrop-blur-xs">
                <ChevronRight className="size-4" />
              </span>
            </button>
          </>
        )}
      </div>

      {/* Jump-Back Floating Return Pill (after non-sequential TOC/search/highlight/scrubber jump) */}
      {jumpBackPresence.mounted && jumpBackPresence.value && (
        <div
          className={cn(
            "absolute bottom-[calc(44px+env(safe-area-inset-bottom,0px))] left-4 z-20 flex items-center gap-1 rounded-full bg-popover/95 py-1 pl-3 pr-1.5 text-xs text-popover-foreground shadow-[0_8px_24px_-4px_rgba(0,0,0,0.2)] ring-1 ring-black/[0.08] backdrop-blur-md transition-all duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] dark:ring-white/[0.12]",
            jumpBackPresence.visible
              ? "translate-y-0 scale-100 opacity-100"
              : "pointer-events-none translate-y-2 scale-95 opacity-0",
          )}
        >
          <button
            type="button"
            onClick={() => {
              const target = jumpBackPresence.value?.cfi ?? {
                fraction: (jumpBackPresence.value?.progress ?? 0) / 100,
              };
              setJumpBack(null);
              void surfaceRef.current?.goTo(target);
            }}
            className="flex cursor-pointer items-center gap-1.5 font-medium hover:opacity-80"
          >
            <Undo2 className="size-3.5 text-editorial-amber" />
            <span>返回刚才位置</span>
            <span className="tabular-nums opacity-65">{jumpBackPresence.value.progress}%</span>
          </button>
          <button
            type="button"
            aria-label="关闭返回提示"
            onClick={() => setJumpBack(null)}
            className="flex size-5 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground"
          >
            <X className="size-3" />
          </button>
        </div>
      )}

      {/* Whisper-quiet Editorial Footer + Hover Interactive Progress Scrubber (Desktop) / Tap-to-Open Toolbar (Mobile) */}
      <footer
        style={{ color: resolvedStyle.mutedTextColor }}
        onClick={() => {
          if (isMobile && !selection) setMobileChromeVisible((v) => !v);
        }}
        className={cn(
          "group/footer relative flex min-h-[30px] shrink-0 items-center justify-between px-5 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom,0px))] text-[11px] select-none",
          isMobile && "cursor-pointer",
        )}
      >
        {/* Ultra-thin amber hairline progress indicator */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] bg-current/8">
          <div
            className="h-full bg-editorial-amber/75 transition-[width] duration-300"
            style={{ width: `${scrubPercent ?? currentPercent}%` }}
          />
        </div>

        {/* Desktop hover-revealed progress scrubber */}
        {!isMobile && book.kind !== "demo" && (
          <div className="absolute inset-x-4 -top-2.5 z-10 flex items-center opacity-0 transition-opacity duration-150 group-hover/footer:opacity-100 focus-within:opacity-100">
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              aria-label="拖动调整阅读进度"
              value={scrubPercent ?? currentPercent}
              onChange={(e) => setScrubPercent(Number(e.target.value))}
              onMouseUp={(e) => {
                const val = Number((e.target as HTMLInputElement).value);
                setScrubPercent(null);
                jumpWithReturn({ fraction: val / 100 });
              }}
              onKeyUp={(e) => {
                const val = Number((e.target as HTMLInputElement).value);
                setScrubPercent(null);
                jumpWithReturn({ fraction: val / 100 });
              }}
              className="reader-scrubber h-4 w-full"
            />
          </div>
        )}

        <span className="max-w-[70%] truncate opacity-75">{currentChapter || book.title}</span>
        <span className="tabular-nums opacity-75">
          {scrubPercent != null ? `跳转至 ${scrubPercent}%` : `${currentPercent}%`}
        </span>
      </footer>

      {/* Mobile Floating Bottom Dock (tap center or footer to toggle; never blocks reading by default) */}
      {isMobile && (
        <div
          style={paperChromeStyle}
          className={cn(
            "fixed inset-x-0 bottom-0 z-20 border-t pt-2.5 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] backdrop-blur-md transition-all duration-200",
            mobileChromeVisible && !selection
              ? "translate-y-0 opacity-100"
              : "pointer-events-none translate-y-full opacity-0",
          )}
        >
          <div className="mb-1 flex items-center justify-between text-[11px] opacity-75">
            <span className="max-w-[75%] truncate">{currentChapter || "正文"}</span>
            <span className="tabular-nums font-medium">{scrubPercent ?? currentPercent}%</span>
          </div>
          {book.kind !== "demo" && (
            <div className="mb-1.5 flex items-center">
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                aria-label="拖动调整阅读进度"
                value={scrubPercent ?? currentPercent}
                onChange={(e) => setScrubPercent(Number(e.target.value))}
                onTouchEnd={(e) => {
                  const val = Number((e.target as HTMLInputElement).value);
                  setScrubPercent(null);
                  jumpWithReturn({ fraction: val / 100 });
                }}
                onMouseUp={(e) => {
                  const val = Number((e.target as HTMLInputElement).value);
                  setScrubPercent(null);
                  jumpWithReturn({ fraction: val / 100 });
                }}
                style={{
                  background: `linear-gradient(to right, var(--editorial-amber) ${scrubPercent ?? currentPercent}%, rgba(128,128,128,0.25) ${scrubPercent ?? currentPercent}%)`,
                  height: "3px",
                  borderRadius: "999px",
                }}
                className="reader-scrubber w-full"
              />
            </div>
          )}
          <div className="grid grid-cols-4">
            <button
              type="button"
              onClick={() => setMobileTocOpen(true)}
              className="flex h-12 cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] opacity-85 active:opacity-100"
            >
              <List className="size-[19px]" />
              <span>目录</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileSettingsOpen(true)}
              className="flex h-12 cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] opacity-85 active:opacity-100"
            >
              <Type className="size-[19px]" />
              <span>排版</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveRightPanel("highlights");
                setMobileDrawerOpen(true);
              }}
              className="flex h-12 cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] opacity-85 active:opacity-100"
            >
              <Highlighter className="size-[19px]" />
              <span>批注</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveRightPanel("ai");
                setMobileDrawerOpen(true);
              }}
              className="flex h-12 cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] opacity-85 active:opacity-100"
            >
              <Sparkles className="size-[19px]" />
              <span>伴读</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );

  // Selection toolbar coordinates (smart above/below flip on desktop; docked island on mobile!)
  const activeSelection = selectionPresence.value;
  const desktopSelectionTop = activeSelection
    ? activeSelection.rect.top < 100
      ? activeSelection.rect.top + activeSelection.rect.height + 10
      : activeSelection.rect.top - 48
    : 0;

  // Fixed parentheses precedence bug for commentDraft positioning
  const activeCommentDraft = commentDraftPresence.value;
  const commentLeft = Math.min(
    window.innerWidth - 336,
    Math.max(
      12,
      activeCommentDraft?.targetSelection?.rect.left ??
        (activeCommentDraft?.targetHighlight ? clickedHighlight?.rect.left : undefined) ??
        24,
    ),
  );
  const commentTop = Math.min(
    window.innerHeight - 210,
    Math.max(
      60,
      (activeCommentDraft?.targetSelection?.rect.top ?? clickedHighlight?.rect.top ?? 120) + 28,
    ),
  );

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-background">
      {/* Desktop Clean Resizable Layout (NO 52px side strip, NO outer AppShell sidebar) */}
      {!isMobile ? (
        <PanelGroup direction="horizontal" className="min-w-0 flex-1">
          {tocOpen && (
            <>
              <Panel defaultSize={20} minSize={14} maxSize={30} order={1}>
                <aside className="flex h-full flex-col border-r border-border/65 bg-sidebar/55">
                  <div className="flex h-11 shrink-0 items-center justify-between border-b border-border/55 px-3.5">
                    <span className="text-[13px] font-medium text-foreground">目录</span>
                    <button
                      type="button"
                      onClick={toggleTocOpen}
                      aria-label="收起目录"
                      className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                  {book.toc.length > 8 && (
                    <div className="px-2.5 pt-2.5">
                      <Input
                        value={tocFilter}
                        onChange={(e) => setTocFilter(e.target.value)}
                        placeholder="筛选章节…"
                        className="h-8 text-xs"
                      />
                    </div>
                  )}
                  <div
                    ref={desktopTocScrollRef}
                    className="editorial-scroll min-h-0 flex-1 overflow-y-auto p-2"
                  >
                    {book.toc.length === 0 ? (
                      <p className="p-4 text-center text-xs text-muted-foreground">暂无目录</p>
                    ) : (
                      <TocTree
                        items={book.toc}
                        currentChapter={currentChapter}
                        filter={tocFilter}
                        onSelect={(href) => jumpWithReturn(href)}
                      />
                    )}
                  </div>
                </aside>
              </Panel>
              <PanelResizeHandle className="w-[3px] cursor-col-resize bg-transparent transition-colors hover:bg-foreground/15" />
            </>
          )}

          <Panel minSize={38} order={2}>
            {readerCanvas}
          </Panel>

          {activeRightPanel && (
            <>
              <PanelResizeHandle className="w-[3px] cursor-col-resize bg-transparent transition-colors hover:bg-foreground/15" />
              <Panel defaultSize={30} minSize={22} maxSize={46} order={3}>
                <div className="h-full border-l border-border/65">{studioDrawerContent}</div>
              </Panel>
            </>
          )}
        </PanelGroup>
      ) : (
        <>
          <div className="min-w-0 flex-1">{readerCanvas}</div>

          {/* Mobile Animated TOC Drawer (smooth slide-in & slide-out) */}
          {mobileTocPresence.mounted && (
            <div
              className={cn(
                "fixed inset-0 z-40 flex bg-black/40 backdrop-blur-[1px] transition-opacity duration-240 ease-out",
                mobileTocPresence.visible ? "opacity-100" : "pointer-events-none opacity-0",
              )}
              onClick={() => setMobileTocOpen(false)}
            >
              <aside
                className={cn(
                  "flex h-full w-[min(84vw,330px)] flex-col bg-background pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] pl-[env(safe-area-inset-left,0px)] shadow-2xl transition-transform duration-240 ease-[cubic-bezier(0.22,1,0.36,1)]",
                  mobileTocPresence.visible ? "translate-x-0" : "-translate-x-full",
                )}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-3 border-b border-border/60 p-4">
                  <div className="w-10 shrink-0">
                    <BookCover
                      seed={book.id}
                      title={book.title}
                      author={book.author}
                      coverSrc={book.coverDataUrl || book.coverUrl}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-editorial-serif text-sm font-semibold">
                      {book.title}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {book.author || "未知作者"}
                    </p>
                  </div>
                </div>
                {book.toc.length > 6 && (
                  <div className="px-3 pt-2.5">
                    <Input
                      value={tocFilter}
                      onChange={(e) => setTocFilter(e.target.value)}
                      placeholder="筛选章节…"
                      className="h-9 text-xs"
                    />
                  </div>
                )}
                <div ref={mobileTocScrollRef} className="min-h-0 flex-1 overflow-y-auto p-2.5">
                  <TocTree
                    items={book.toc}
                    currentChapter={currentChapter}
                    filter={tocFilter}
                    onSelect={(href) => {
                      jumpWithReturn(href);
                      setMobileTocOpen(false);
                    }}
                  />
                </div>
              </aside>
            </div>
          )}

          {/* Mobile Typography Sheet */}
          <ReaderSettingsPopover
            preferences={readerPrefs}
            onChange={handlePreferencesChange}
            isMobile
            open={mobileSettingsOpen}
            onOpenChange={setMobileSettingsOpen}
          />

          {/* Mobile Studio Bottom Sheet with smooth slide-in/out & real Drag-to-Dismiss */}
          {mobileDrawerPresence.mounted && (
            <div
              className={cn(
                "fixed inset-0 z-40 flex flex-col justify-end bg-black/40 backdrop-blur-[1px] transition-opacity duration-240 ease-out",
                mobileDrawerPresence.visible ? "opacity-100" : "pointer-events-none opacity-0",
              )}
              onClick={() => setMobileDrawerOpen(false)}
            >
              <div
                style={{
                  transform: !mobileDrawerPresence.visible
                    ? "translateY(100%)"
                    : sheetDragY > 0
                      ? `translateY(${sheetDragY}px)`
                      : "translateY(0)",
                  transition:
                    sheetDragStartRef.current != null
                      ? "none"
                      : "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
                }}
                className="flex h-[min(88dvh,calc(100dvh-env(safe-area-inset-top,0px)-12px))] flex-col overflow-hidden rounded-t-2xl bg-background pb-[env(safe-area-inset-bottom,0px)] shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="下拉或点击收起面板"
                  onClick={() => setMobileDrawerOpen(false)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      setMobileDrawerOpen(false);
                    }
                  }}
                  onTouchStart={(e) => {
                    sheetDragStartRef.current = e.touches[0]?.clientY ?? null;
                  }}
                  onTouchMove={(e) => {
                    if (sheetDragStartRef.current == null) return;
                    const dy = (e.touches[0]?.clientY ?? 0) - sheetDragStartRef.current;
                    setSheetDragY(Math.max(0, dy));
                  }}
                  onTouchEnd={() => {
                    const dragged = sheetDragY;
                    sheetDragStartRef.current = null;
                    if (dragged > 92) {
                      setMobileDrawerOpen(false);
                    } else {
                      setSheetDragY(0);
                    }
                  }}
                  className="flex w-full shrink-0 cursor-grab touch-none justify-center py-3 active:cursor-grabbing"
                >
                  <span className="h-1 w-10 rounded-full bg-border" />
                </div>
                <div className="min-h-0 flex-1 overflow-hidden">{studioDrawerContent}</div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Selection Action Toolbar: Desktop floating capsule / Mobile bottom action island */}
      {selectionPresence.mounted && activeSelection && (
        <div
          className={cn(
            "fixed z-30 flex items-center gap-0.5 rounded-full bg-popover/96 p-1 text-popover-foreground ring-1 ring-black/[0.08] shadow-[0_12px_32px_-4px_rgba(15,15,15,0.2)] backdrop-blur-md transition-all duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] dark:ring-white/[0.12]",
            isMobile && "inset-x-4 bottom-[calc(14px+env(safe-area-inset-bottom,0px))] justify-around py-1.5",
            selectionPresence.visible
              ? "translate-y-0 scale-100 opacity-100"
              : isMobile
                ? "pointer-events-none translate-y-6 opacity-0"
                : "pointer-events-none translate-y-1.5 scale-95 opacity-0",
          )}
          style={
            isMobile
              ? undefined
              : {
                  left: Math.min(window.innerWidth - 300, Math.max(12, activeSelection.rect.left)),
                  top: desktopSelectionTop,
                }
          }
        >
          <Button
            variant="ghost"
            size={isMobile ? "sm" : "xs"}
            className="rounded-full"
            onClick={() => {
              createHighlightMutation.mutate(
                {
                  kind: "highlight",
                  text: activeSelection.text,
                  cfi: activeSelection.cfi,
                  chapter: activeSelection.chapter,
                  page: activeSelection.page ?? null,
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
            <span className="size-2.5 rounded-full bg-editorial-amber" />
            高亮
          </Button>
          <Button
            variant="ghost"
            size={isMobile ? "sm" : "xs"}
            className="rounded-full"
            onClick={() =>
              setCommentDraft({ mode: "create", targetSelection: activeSelection, text: "" })
            }
          >
            <MessageSquare className="size-3.5" />
            评论
          </Button>
          <Button
            variant="ghost"
            size={isMobile ? "sm" : "xs"}
            className="rounded-full"
            onClick={() => {
              setPendingQuote({ text: activeSelection.text, chapter: activeSelection.chapter });
              setActiveRightPanel("ai");
              if (isMobile) setMobileDrawerOpen(true);
              setSelection(null);
              surfaceRef.current?.clearSelection();
            }}
          >
            <Sparkles className="size-3.5" />
            伴读
          </Button>
          <Button
            variant="ghost"
            size={isMobile ? "sm" : "xs"}
            className="rounded-full"
            onClick={() => void handleLookupTerm(activeSelection)}
          >
            <BookMarked className="size-3.5" />
            查词
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="rounded-full"
            title="复制"
            aria-label="复制"
            onClick={() => {
              void navigator.clipboard.writeText(activeSelection.text);
              setSelection(null);
              surfaceRef.current?.clearSelection();
              toast.success("已复制");
            }}
          >
            <Copy className="size-3.5" />
          </Button>
        </div>
      )}

      {/* Existing Highlight / Comment / Term Inline Preview Popover */}
      {clickedHighlightPresence.mounted && clickedHighlightPresence.value && (() => {
        const activeHlEvt = clickedHighlightPresence.value;
        const hl = activeHlEvt.highlight;
        const isTerm = hl.kind === "term";
        const hasBody = Boolean((isTerm && hl.definition?.trim()) || hl.comment?.trim());

        if (hasBody) {
          return (
            <div
              className={cn(
                "fixed z-30 flex flex-col gap-2.5 bg-popover/98 p-3.5 text-popover-foreground ring-1 ring-black/[0.08] shadow-[0_16px_42px_-6px_rgba(15,15,15,0.24)] backdrop-blur-md transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] dark:ring-white/[0.12]",
                isMobile
                  ? "inset-x-0 bottom-0 rounded-t-2xl pb-[calc(14px+env(safe-area-inset-bottom,0px))]"
                  : "w-[328px] rounded-xl",
                clickedHighlightPresence.visible
                  ? "translate-y-0 scale-100 opacity-100"
                  : isMobile
                    ? "pointer-events-none translate-y-full opacity-0"
                    : "pointer-events-none translate-y-2 scale-95 opacity-0",
              )}
              style={
                isMobile
                  ? undefined
                  : {
                      left: Math.min(window.innerWidth - 344, Math.max(12, activeHlEvt.rect.left)),
                      top: Math.min(
                        window.innerHeight - 240,
                        Math.max(54, activeHlEvt.rect.top + activeHlEvt.rect.height + 10),
                      ),
                    }
              }
            >
              <div className="flex items-start justify-between gap-2">
                <p className="line-clamp-2 border-l-2 border-editorial-amber/80 pl-2.5 font-editorial-serif text-xs leading-relaxed text-muted-foreground">
                  {hl.text}
                </p>
                <button
                  type="button"
                  aria-label="关闭预览"
                  onClick={() => setClickedHighlight(null)}
                  className="shrink-0 cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </div>

              <div className="editorial-scroll max-h-44 overflow-y-auto text-[13px] leading-relaxed text-foreground">
                {isTerm && hl.definition ? (
                  <MarkdownContent content={hl.definition} />
                ) : (
                  <p className="whitespace-pre-wrap">{hl.comment}</p>
                )}
              </div>

              <div className="flex items-center justify-between gap-1 border-t border-border/55 pt-2">
                <div className="flex items-center gap-1">
                  {!isTerm && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        setCommentDraft({
                          mode: "edit",
                          targetHighlight: hl,
                          text: hl.comment ?? "",
                        })
                      }
                    >
                      <MessageSquare className="size-3" />
                      编辑
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setPendingQuote({ text: hl.text, chapter: hl.chapter });
                      setActiveRightPanel("ai");
                      if (isMobile) setMobileDrawerOpen(true);
                      setClickedHighlight(null);
                    }}
                  >
                    <Sparkles className="size-3" />
                    问伴读
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setActiveRightPanel(isTerm ? "glossary" : "comments");
                      if (isMobile) setMobileDrawerOpen(true);
                      setClickedHighlight(null);
                    }}
                  >
                    全部批注
                  </Button>
                </div>
                <Button
                  variant="ghost"
                  size="xs"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => deleteHighlightMutation.mutate(hl.id)}
                >
                  <Trash2 className="size-3" />
                </Button>
              </div>
            </div>
          );
        }

        return (
          <div
            className={cn(
              "fixed z-30 flex items-center gap-0.5 rounded-full bg-popover/96 p-1 text-popover-foreground ring-1 ring-black/[0.08] shadow-[0_12px_32px_-4px_rgba(15,15,15,0.2)] backdrop-blur-md transition-all duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] dark:ring-white/[0.12]",
              isMobile && "inset-x-4 bottom-[calc(14px+env(safe-area-inset-bottom,0px))] justify-around py-1.5",
              clickedHighlightPresence.visible
                ? "translate-y-0 scale-100 opacity-100"
                : isMobile
                  ? "pointer-events-none translate-y-6 opacity-0"
                  : "pointer-events-none translate-y-1.5 scale-95 opacity-0",
            )}
            style={
              isMobile
                ? undefined
                : {
                    left: Math.min(window.innerWidth - 300, Math.max(12, activeHlEvt.rect.left)),
                    top: Math.max(54, activeHlEvt.rect.top - 48),
                  }
            }
          >
            <Button
              variant="ghost"
              size="xs"
              className="rounded-full"
              onClick={() =>
                setCommentDraft({
                  mode: "edit",
                  targetHighlight: hl,
                  text: hl.comment ?? "",
                })
              }
            >
              <MessageSquare className="size-3.5" />
              添加评论
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="rounded-full"
              onClick={() => {
                setPendingQuote({ text: hl.text, chapter: hl.chapter });
                setActiveRightPanel("ai");
                if (isMobile) setMobileDrawerOpen(true);
                setClickedHighlight(null);
              }}
            >
              <Sparkles className="size-3.5" />
              伴读
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="rounded-full"
              onClick={() => {
                setActiveRightPanel("highlights");
                if (isMobile) setMobileDrawerOpen(true);
                setClickedHighlight(null);
              }}
            >
              查看批注
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="rounded-full text-destructive hover:text-destructive"
              onClick={() => deleteHighlightMutation.mutate(hl.id)}
            >
              <Trash2 className="size-3.5" />
              取消
            </Button>
          </div>
        );
      })()}

      {/* Inline Floating Comment Composer (Mobile bottom-docked, Desktop anchored cleanly) */}
      {commentDraftPresence.mounted && activeCommentDraft && (
        <div
          className={cn(
            "fixed z-35 bg-popover p-3.5 text-popover-foreground ring-1 ring-black/[0.08] shadow-[0_16px_42px_-6px_rgba(15,15,15,0.24)] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] dark:ring-white/[0.12]",
            isMobile
              ? "inset-x-0 bottom-0 rounded-t-2xl pb-[calc(14px+env(safe-area-inset-bottom,0px))]"
              : "w-[320px] rounded-xl",
            commentDraftPresence.visible
              ? "translate-y-0 scale-100 opacity-100"
              : isMobile
                ? "pointer-events-none translate-y-full opacity-0"
                : "pointer-events-none translate-y-2 scale-95 opacity-0",
          )}
          style={isMobile ? undefined : { left: commentLeft, top: commentTop }}
        >
          <p className="mb-2 line-clamp-2 border-l-2 border-editorial-amber pl-2.5 font-editorial-serif text-xs text-muted-foreground">
            {activeCommentDraft.targetSelection?.text ?? activeCommentDraft.targetHighlight?.text}
          </p>
          <Textarea
            autoFocus
            value={activeCommentDraft.text}
            onChange={(e) => setCommentDraft({ ...activeCommentDraft, text: e.target.value })}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                handleSaveComment();
              } else if (e.key === "Escape") {
                setCommentDraft(null);
              }
            }}
            placeholder="写下此刻的想法…"
            className="min-h-[80px] text-[13.5px]"
          />
          <div className="mt-2.5 flex items-center justify-between">
            <span className="hidden text-[11px] text-muted-foreground/75 sm:inline">
              ⌘/Ctrl + Enter 保存
            </span>
            <div className="ml-auto flex gap-1.5">
              <Button variant="ghost" size="xs" onClick={() => setCommentDraft(null)}>
                取消
              </Button>
              <Button
                variant="accent"
                size="xs"
                disabled={!activeCommentDraft.text.trim()}
                onClick={handleSaveComment}
              >
                保存
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Reference Dialog */}
      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent className="max-w-sm">
          <DialogTitle>阅读快捷键</DialogTitle>
          <div className="divide-y divide-border/55 pt-1 text-xs">
            {[
              { keys: "← / ↑ / Shift+Space", desc: "上一页" },
              { keys: "→ / ↓ / Space", desc: "下一页" },
              { keys: "双指左右滑 / 滚轮", desc: "触控板与鼠标翻页" },
              { keys: "T", desc: "展开 / 收起目录" },
              { keys: "A", desc: "展开 / 收起 AI 伴读" },
              { keys: "⌘F 或 /", desc: "全书正文检索" },
              { keys: "[ / ]", desc: "缩小 / 增大字号" },
              { keys: "?", desc: "打开快捷键速查" },
            ].map((row) => (
              <div key={row.desc} className="flex items-center justify-between py-2.5">
                <span className="text-muted-foreground">{row.desc}</span>
                <kbd className="rounded border border-border/80 bg-foreground/[0.04] px-2 py-0.5 font-mono text-[11px] text-foreground">
                  {row.keys}
                </kbd>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
