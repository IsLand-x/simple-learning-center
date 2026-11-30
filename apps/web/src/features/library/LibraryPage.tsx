import {
  DEFAULT_READER_PREFERENCES,
  type BookItem,
  type BookList,
} from "@learning-center/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArrowDownUp,
  ArrowRight,
  BookOpen,
  Bookmark,
  Check,
  Copy,
  FolderPlus,
  Loader2,
  LogOut,
  Moon,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Share2,
  Sun,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { BookCover } from "@/components/BookCover";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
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
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useHistoryDismiss } from "@/hooks/useHistoryDismiss";
import {
  queryKeys,
  useBookListsQuery,
  useBooksQuery,
  usePreferencesQuery,
  useTrashBooksQuery,
} from "@/hooks/useQueries";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { resolveReaderStyle } from "@/lib/reader-themes";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/ui-store";

type ShelfTab = "reading" | "archived" | "lists" | "trash";
type ShelfSort = "recent" | "added" | "progress" | "title";

const SORT_LABELS: Record<ShelfSort, string> = {
  recent: "最近阅读",
  added: "最近导入",
  progress: "阅读进度",
  title: "书名排序",
};

export function LibraryPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { data: session } = authClient.useSession();
  const resolvedTheme = useUiStore((s) => s.resolvedTheme);
  const cycleTheme = useUiStore((s) => s.cycleTheme);
  const setOpeningBook = useUiStore((s) => s.setOpeningBook);
  const closingBookId = useUiStore((s) => s.closingBook?.bookId ?? null);
  const prefsQuery = usePreferencesQuery();
  const openNavTimerRef = useRef<number | null>(null);

  // Pre-warm ReaderPage lazy bundle during idle time so mobile book-opening never stalls
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void import("@/features/reader/ReaderPage");
    }, 900);
    return () => {
      window.clearTimeout(timer);
      if (openNavTimerRef.current !== null) {
        window.clearTimeout(openNavTimerRef.current);
      }
    };
  }, []);

  const openBookWithFlip = (book: BookItem, containerEl: HTMLElement | null) => {
    const coverEl = containerEl?.querySelector<HTMLElement>("[data-book-cover]") ?? containerEl;
    const rawRect = coverEl?.getBoundingClientRect();
    const fallbackW = Math.min(180, window.innerWidth * 0.42);
    const fallbackH = fallbackW * 1.5;
    const rect =
      rawRect && rawRect.width > 0 && rawRect.height > 0
        ? {
            left: rawRect.left,
            top: rawRect.top,
            width: rawRect.width,
            height: rawRect.height,
          }
        : {
            left: (window.innerWidth - fallbackW) / 2,
            top: (window.innerHeight - fallbackH) / 2,
            width: fallbackW,
            height: fallbackH,
          };
    const style = resolveReaderStyle(
      prefsQuery.data?.readerPreferences ?? DEFAULT_READER_PREFERENCES,
    );
    setOpeningBook({
      bookId: book.id,
      title: book.title,
      author: book.author,
      coverSrc: book.coverDataUrl || book.coverUrl || undefined,
      rect,
      paperColor: style.paperColor,
      textColor: style.textColor,
      isDark: style.isDark,
      startedAt: Date.now(),
      ready: false,
    });
    // Let the GPU compositor kick off the 3D cover flip before React mounts ReaderPage on mobile
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      navigate(`/books/${book.id}`);
      return;
    }
    if (openNavTimerRef.current !== null) {
      window.clearTimeout(openNavTimerRef.current);
    }
    openNavTimerRef.current = window.setTimeout(() => {
      openNavTimerRef.current = null;
      navigate(`/books/${book.id}`);
    }, 110);
  };

  const handleSignOut = async () => {
    try {
      await authClient.signOut();
      navigate("/login", { replace: true });
    } catch {
      toast.error("退出登录失败");
    }
  };

  const [tab, setTab] = useState<ShelfTab>("reading");
  const [sortBy, setSortBy] = useState<ShelfSort>("recent");
  const [search, setSearch] = useState("");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  useHistoryDismiss(mobileSearchOpen, () => {
    setSearch("");
    setMobileSearchOpen(false);
  });

  // Cmd/Ctrl+K or '/' focuses search immediately
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        (e.target as HTMLElement | null)?.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (!inInput && e.key === "/" && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [draggingOver, setDraggingOver] = useState(false);

  // Dialog states
  const [renamingBook, setRenamingBook] = useState<BookItem | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [renameAuthor, setRenameAuthor] = useState("");

  const [sharingBook, setSharingBook] = useState<BookItem | null>(null);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [shareLoading, setShareLoading] = useState(false);

  const [confirmTrash, setConfirmTrash] = useState<BookItem | null>(null);
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState<BookItem | null>(null);

  const [listDialogOpen, setListDialogOpen] = useState(false);
  const [editingList, setEditingList] = useState<BookList | null>(null);
  const [listName, setListName] = useState("");
  const [listNote, setListNote] = useState("");
  const [listBookIds, setListBookIds] = useState<string[]>([]);

  const booksQuery = useBooksQuery();
  const bookListsQuery = useBookListsQuery();
  const trashQuery = useTrashBooksQuery(tab === "trash");

  const books = booksQuery.data ?? [];
  const bookLists = bookListsQuery.data ?? [];
  const trashBooks = trashQuery.data ?? [];

  const createDemoMutation = useMutation({
    mutationFn: () => api.createDemoBook(),
    onSuccess: (book) => {
      void qc.invalidateQueries({ queryKey: queryKeys.books });
      toast.success("已打开示范书");
      navigate(`/books/${book.id}`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "创建示范书失败"),
  });

  const updateBookMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: Parameters<typeof api.updateBook>[1] }) =>
      api.updateBook(id, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.books });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "更新失败"),
  });

  const trashBookMutation = useMutation({
    mutationFn: (id: string) => api.trashBook(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.books });
      void qc.invalidateQueries({ queryKey: queryKeys.trashBooks });
      void qc.invalidateQueries({ queryKey: queryKeys.bookLists });
      toast.success("已移入回收站");
      setConfirmTrash(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "操作失败"),
  });

  const restoreBookMutation = useMutation({
    mutationFn: (id: string) => api.restoreBook(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.books });
      void qc.invalidateQueries({ queryKey: queryKeys.trashBooks });
      void qc.invalidateQueries({ queryKey: queryKeys.bookLists });
      toast.success("已恢复至书架");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "恢复失败"),
  });

  const deleteBookMutation = useMutation({
    mutationFn: (id: string) => api.deleteBook(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.books });
      void qc.invalidateQueries({ queryKey: queryKeys.trashBooks });
      toast.success("已彻底删除书籍及关联数据");
      setConfirmPermanentDelete(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "删除失败"),
  });

  const saveListMutation = useMutation({
    mutationFn: async () => {
      if (editingList) {
        return api.updateBookList(editingList.id, {
          name: listName.trim(),
          note: listNote.trim(),
          bookIds: listBookIds,
        });
      }
      return api.createBookList({
        name: listName.trim(),
        note: listNote.trim(),
        bookIds: listBookIds,
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.bookLists });
      setListDialogOpen(false);
      toast.success(editingList ? "书单已更新" : "已创建书单");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "保存书单失败"),
  });

  const deleteListMutation = useMutation({
    mutationFn: (id: string) => api.deleteBookList(id),
    onSuccess: (_, id) => {
      void qc.invalidateQueries({ queryKey: queryKeys.bookLists });
      if (selectedListId === id) setSelectedListId(null);
      toast.success("书单已删除");
    },
  });

  const toggleBookInListMutation = useMutation({
    mutationFn: ({ list, bookId }: { list: BookList; bookId: string }) => {
      const exists = list.bookIds.includes(bookId);
      const nextIds = exists
        ? list.bookIds.filter((id) => id !== bookId)
        : [...list.bookIds, bookId];
      return api.updateBookList(list.id, {
        name: list.name,
        note: list.note,
        bookIds: nextIds,
      });
    },
    onSuccess: (_, { list, bookId }) => {
      void qc.invalidateQueries({ queryKey: queryKeys.bookLists });
      const wasIn = list.bookIds.includes(bookId);
      toast.success(wasIn ? `已从「${list.name}」移出` : `已加入「${list.name}」`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "操作失败"),
  });

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    let successCount = 0;
    try {
      for (const file of Array.from(files)) {
        if (!/\.epub$/i.test(file.name)) {
          toast.error(`已跳过非 EPUB 文件：${file.name}`);
          continue;
        }
        try {
          await api.uploadBook(file);
          successCount += 1;
        } catch (err) {
          toast.error(`导入「${file.name}」失败：${err instanceof Error ? err.message : "未知错误"}`);
        }
      }
      if (successCount > 0) {
        void qc.invalidateQueries({ queryKey: queryKeys.books });
        toast.success(`成功导入 ${successCount} 本书`);
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const openShareModal = async (book: BookItem) => {
    setSharingBook(book);
    setShareToken(null);
    setShareLoading(true);
    try {
      const status = await api.getBookShare(book.id);
      setShareToken(status.token);
    } catch {
      toast.error("读取分享状态失败");
    } finally {
      setShareLoading(false);
    }
  };

  const readingCount = useMemo(() => books.filter((b) => !b.archivedAt).length, [books]);

  const continueBook = useMemo(() => {
    const active = books.filter((b) => !b.archivedAt && (b.locationUpdatedAt || b.progress > 0));
    if (active.length === 0) return null;
    return [...active].sort(
      (a, b) => (b.locationUpdatedAt ?? b.updatedAt) - (a.locationUpdatedAt ?? a.updatedAt),
    )[0]!;
  }, [books]);

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matchQuery = (b: BookItem) =>
      !q || b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q);

    let list: BookItem[];
    if (tab === "trash") {
      return trashBooks.filter(matchQuery);
    } else if (tab === "archived") {
      list = books.filter((b) => Boolean(b.archivedAt) && matchQuery(b));
    } else if (tab === "lists") {
      if (!selectedListId) return [];
      const activeBookList = bookLists.find((l) => l.id === selectedListId);
      if (!activeBookList) return [];
      const byId = new Map(books.map((b) => [b.id, b]));
      list = activeBookList.bookIds
        .map((id) => byId.get(id))
        .filter((b): b is BookItem => b !== undefined && matchQuery(b));
    } else {
      list = books.filter((b) => !b.archivedAt && matchQuery(b));
    }

    return [...list].sort((a, b) => {
      // Keep pinned books surfaced first on shelf tabs
      const pinDiff = (b.pinnedAt ? 1 : 0) - (a.pinnedAt ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      if (sortBy === "added") return b.createdAt - a.createdAt;
      if (sortBy === "progress") return b.progress - a.progress;
      if (sortBy === "title") return a.title.localeCompare(b.title, "zh-CN");
      return (
        (b.locationUpdatedAt ?? b.updatedAt ?? b.createdAt) -
        (a.locationUpdatedAt ?? a.updatedAt ?? a.createdAt)
      );
    });
  }, [books, trashBooks, bookLists, tab, selectedListId, search, sortBy]);

  const activeList = bookLists.find((l) => l.id === selectedListId) ?? null;

  return (
    <div
      className="editorial-scroll relative h-full overflow-y-auto bg-background"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDraggingOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDraggingOver(false);
        void handleFilesSelected(e.dataTransfer.files);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".epub,application/epub+zip"
        multiple
        className="hidden"
        onChange={(e) => void handleFilesSelected(e.target.files)}
      />

      {/* Subtle Drag & Drop Overlay */}
      {draggingOver && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-background/85 backdrop-blur-xs">
          <div className="rounded-2xl border border-dashed border-foreground/30 px-10 py-8 text-center">
            <Upload className="mx-auto mb-2.5 size-6 text-foreground/75" />
            <p className="font-editorial-serif text-base font-medium">松开鼠标导入 EPUB 电子书</p>
          </div>
        </div>
      )}

      <div className="mx-auto max-w-[1280px] pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(3rem+env(safe-area-inset-bottom,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] md:px-10 md:pt-8 md:pb-16">
        {/* Top Masthead */}
        <header className="flex h-11 items-center justify-between gap-3">
          {mobileSearchOpen ? (
            <div className="flex w-full items-center gap-2 md:hidden">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  autoFocus
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索书名或作者…"
                  className="h-9 rounded-full border-transparent bg-foreground/[0.05] pl-9 pr-3"
                />
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch("");
                  setMobileSearchOpen(false);
                }}
              >
                取消
              </Button>
            </div>
          ) : (
            <>
              <div className="flex items-baseline gap-2.5">
                <h1 className="font-editorial-serif text-[21px] font-semibold tracking-tight text-foreground md:text-[26px]">
                  个人书房
                </h1>
              </div>

              {/* Desktop actions */}
              <div className="hidden items-center gap-1.5 md:flex">
                <div className="relative w-56">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground/75" />
                  <Input
                    ref={searchInputRef}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setSearch("");
                        searchInputRef.current?.blur();
                      }
                    }}
                    placeholder="搜索书名或作者 (⌘K)"
                    className="h-8 rounded-full border-transparent bg-foreground/[0.04] pl-8 pr-7 text-[13px] focus-visible:border-border/80 focus-visible:bg-background"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      aria-label="清空搜索"
                      className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>

                <Button
                  variant="accent"
                  size="sm"
                  className="ml-1 rounded-full px-3.5"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Plus className="size-3.5" />
                  )}
                  {uploading ? "导入中…" : "导入 EPUB"}
                </Button>

                <span className="mx-1.5 h-4 w-px bg-border/75" aria-hidden="true" />

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={cycleTheme}
                      aria-label={resolvedTheme === "dark" ? "切换浅色模式" : "切换深色模式"}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      {resolvedTheme === "dark" ? (
                        <Sun className="size-[17px] stroke-[1.7]" />
                      ) : (
                        <Moon className="size-[17px] stroke-[1.7]" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {resolvedTheme === "dark" ? "切换浅色模式" : "切换深色模式"}
                  </TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => navigate("/settings")}
                      aria-label="设置"
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <Settings className="size-[17px] stroke-[1.7]" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>设置</TooltipContent>
                </Tooltip>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="账号与更多"
                      className="ml-0.5 flex size-8 cursor-pointer items-center justify-center rounded-full border border-border/75 bg-foreground/[0.03] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
                    >
                      <User className="size-4 stroke-[1.7]" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    {session?.user?.email && (
                      <>
                        <DropdownMenuLabel className="font-normal">
                          <p className="truncate text-xs font-medium text-foreground">
                            {session.user.name || "个人书房"}
                          </p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {session.user.email}
                          </p>
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                      </>
                    )}
                    <DropdownMenuItem
                      disabled={createDemoMutation.isPending}
                      onClick={() => createDemoMutation.mutate()}
                    >
                      <BookOpen className="size-3.5" />
                      打开阅读示范书
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => navigate("/settings")}>
                      <Settings className="size-3.5" />
                      偏好与模型设置
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onClick={() => void handleSignOut()}
                    >
                      <LogOut className="size-3.5" />
                      退出登录
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {/* Mobile compact actions */}
              <div className="flex items-center gap-0.5 md:hidden">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="搜索书籍"
                  onClick={() => setMobileSearchOpen(true)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <Search className="size-[18px]" />
                </Button>
                <Button
                  variant="accent"
                  size="sm"
                  className="mx-1 h-8 rounded-full px-3 text-xs"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Plus className="size-3.5" />
                  )}
                  导入
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="设置"
                  onClick={() => navigate("/settings")}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <Settings className="size-[18px]" />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="账号与外观"
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <User className="size-[18px]" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    {session?.user?.email && (
                      <>
                        <DropdownMenuLabel className="font-normal">
                          <p className="truncate text-xs font-medium text-foreground">
                            {session.user.name || "个人书房"}
                          </p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {session.user.email}
                          </p>
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                      </>
                    )}
                    <DropdownMenuItem onClick={cycleTheme}>
                      {resolvedTheme === "dark" ? (
                        <Sun className="size-3.5" />
                      ) : (
                        <Moon className="size-3.5" />
                      )}
                      {resolvedTheme === "dark" ? "切换浅色模式" : "切换深色模式"}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={createDemoMutation.isPending}
                      onClick={() => createDemoMutation.mutate()}
                    >
                      <BookOpen className="size-3.5" />
                      打开阅读示范书
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onClick={() => void handleSignOut()}
                    >
                      <LogOut className="size-3.5" />
                      退出登录
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </>
          )}
        </header>

        {/* Quiet Editorial Underline Navigation */}
        <div className="mt-4 flex items-center justify-between border-b border-border/65 md:mt-6">
          <div className="no-scrollbar flex items-center gap-6 overflow-x-auto">
            {(
              [
                { id: "reading", label: "在读", count: readingCount },
                { id: "archived", label: "已归档" },
                { id: "lists", label: "书单", count: bookLists.length },
                { id: "trash", label: "回收站" },
              ] as const
            ).map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    if (item.id === "lists" && !selectedListId && bookLists[0]) {
                      setSelectedListId(bookLists[0].id);
                    }
                  }}
                  className={cn(
                    "relative shrink-0 cursor-pointer pb-2.5 text-[13.5px] transition-colors",
                    active
                      ? "font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{item.label}</span>
                  {"count" in item && item.count > 0 && (
                    <span className="ml-1 text-[11px] tabular-nums opacity-60">{item.count}</span>
                  )}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-foreground" />
                  )}
                </button>
              );
            })}
          </div>

          {tab !== "trash" && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="mb-1.5 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
                >
                  <ArrowDownUp className="size-3" />
                  <span>{SORT_LABELS[sortBy]}</span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {(Object.keys(SORT_LABELS) as ShelfSort[]).map((key) => (
                  <DropdownMenuItem key={key} onClick={() => setSortBy(key)}>
                    <Check
                      className={cn("size-3.5", sortBy === key ? "opacity-100" : "opacity-0")}
                    />
                    {SORT_LABELS[key]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {/* Quiet Continue-Reading Spotlight Strip */}
        {tab === "reading" && !search && continueBook && (
          <div
            data-continue-book-id={continueBook.id}
            onClick={(e) => openBookWithFlip(continueBook, e.currentTarget)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openBookWithFlip(continueBook, e.currentTarget);
              }
            }}
            className="group mt-5 flex cursor-pointer items-center gap-4 border-b border-border/55 pb-5 transition-colors"
          >
            <div className="w-11 shrink-0 sm:w-12">
              <BookCover
                seed={continueBook.id}
                title={continueBook.title}
                author={continueBook.author}
                coverSrc={continueBook.coverDataUrl || continueBook.coverUrl}
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium tracking-wide text-editorial-amber">继续阅读</p>
              <p className="mt-0.5 truncate font-editorial-serif text-[15px] font-medium text-foreground sm:text-base">
                {continueBook.title}
              </p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {continueBook.currentChapter || continueBook.author || "上次阅读进度"}
                {" · "}
                <span className="tabular-nums">{Math.round(continueBook.progress)}%</span>
              </p>
            </div>
            <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-foreground/[0.06] px-3 text-xs font-medium text-foreground transition-all group-hover:bg-foreground group-hover:text-background">
              <span>续读</span>
              <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </div>
        )}

        {/* Book Lists Horizontal Pills */}
        {tab === "lists" && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {bookLists.map((list) => {
              const active = selectedListId === list.id;
              return (
                <button
                  key={list.id}
                  type="button"
                  onClick={() => setSelectedListId(list.id)}
                  className={cn(
                    "flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs transition-colors",
                    active
                      ? "border-foreground bg-foreground text-background font-medium"
                      : "border-border/80 bg-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                  )}
                >
                  <span>{list.name}</span>
                  <span className="tabular-nums opacity-65">{list.bookIds.length}</span>
                </button>
              );
            })}
            <Button
              variant="ghost"
              size="xs"
              className="rounded-full text-muted-foreground hover:text-foreground"
              onClick={() => {
                setEditingList(null);
                setListName("");
                setListNote("");
                setListBookIds([]);
                setListDialogOpen(true);
              }}
            >
              <FolderPlus className="size-3.5" />
              新建书单
            </Button>

            {activeList && (
              <div className="ml-auto flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setEditingList(activeList);
                    setListName(activeList.name);
                    setListNote(activeList.note);
                    setListBookIds(activeList.bookIds);
                    setListDialogOpen(true);
                  }}
                >
                  <Pencil className="size-3.5" />
                  编辑
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => deleteListMutation.mutate(activeList.id)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            )}
          </div>
        )}

        {tab === "lists" && activeList?.note && (
          <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">
            {activeList.note}
          </p>
        )}

        {/* Loading Skeleton Grid */}
        {(booksQuery.isLoading || (tab === "trash" && trashQuery.isLoading)) && (
          <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 md:gap-x-7 md:gap-y-10 lg:grid-cols-5 xl:grid-cols-6">
            {Array.from({ length: 12 }).map((_, idx) => (
              <div key={idx} className="space-y-2.5">
                <Skeleton className="aspect-[2/3] w-full rounded-[4px]" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            ))}
          </div>
        )}

        {/* Editorial Empty State */}
        {!booksQuery.isLoading && filteredBooks.length === 0 && (
          <div className="flex min-h-[380px] flex-col items-center justify-center px-4 text-center">
            <p className="font-editorial-serif text-lg font-medium text-foreground">
              {tab === "trash"
                ? "回收站空空如也"
                : tab === "archived"
                  ? "暂无已归档藏书"
                  : tab === "lists"
                    ? bookLists.length === 0
                      ? "按主题整理你的第一份书单"
                      : "这份书单还没有收入书籍"
                    : search
                      ? `未找到与「${search}」相关的书籍`
                      : "把第一本电子书放上书架"}
            </p>
            <p className="mt-2 max-w-xs text-[13px] leading-relaxed text-muted-foreground">
              {tab === "reading" && !search
                ? "支持将本地 EPUB 文件直接拖入此页面，或先翻阅示范书感受阅读体验。"
                : tab === "trash"
                  ? "移入回收站的书籍与批注会保留 30 天，随时可无损恢复。"
                  : ""}
            </p>
            {tab === "reading" && !search && (
              <div className="mt-5 flex items-center gap-2.5">
                <Button
                  variant="accent"
                  size="sm"
                  className="rounded-full px-4"
                  onClick={() => fileInputRef.current?.click()}
                >
                  导入 EPUB
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full px-4"
                  onClick={() => createDemoMutation.mutate()}
                >
                  翻阅示范书
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Tactile 2:3 Cover-First Editorial Bookshelf */}
        {filteredBooks.length > 0 && (
          <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:mt-7 md:grid-cols-4 md:gap-x-7 md:gap-y-10 lg:grid-cols-5 xl:grid-cols-6">
            {filteredBooks.map((book) => {
              const coverSrc = book.coverDataUrl || book.coverUrl || undefined;
              const pct = Math.min(100, Math.max(0, Math.round(book.progress)));
              return (
                <article
                  key={book.id}
                  data-shelf-book-id={book.id}
                  onClick={(e) => {
                    if (tab !== "trash") openBookWithFlip(book, e.currentTarget);
                  }}
                  className={cn(
                    "group relative flex flex-col",
                    tab !== "trash" && "cursor-pointer",
                  )}
                >
                  <div className={cn("relative", closingBookId === book.id && "opacity-0")}>
                    <BookCover
                      seed={book.id}
                      title={book.title}
                      author={book.author}
                      coverSrc={coverSrc}
                      progress={tab !== "trash" ? pct : 0}
                      interactive={tab !== "trash"}
                    />

                    {/* Subtle editorial bookmark ribbon for pinned books */}
                    {book.pinnedAt && tab !== "trash" && (
                      <span
                        title="已置顶"
                        className="pointer-events-none absolute top-0 left-2.5 z-[4] flex h-5 w-4 items-center justify-center rounded-b-[3px] bg-editorial-amber text-white shadow-xs"
                      >
                        <Bookmark className="size-2.5 fill-current" />
                      </span>
                    )}

                    {/* Desktop hover glassmorphic menu / Trash quick actions */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className={cn(
                        "absolute top-2 right-2 z-[5] transition-opacity duration-150",
                        tab === "trash"
                          ? "opacity-100"
                          : "opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100",
                      )}
                    >
                      {tab === "trash" ? (
                        <div className="flex items-center gap-1 rounded-full bg-background/90 p-0.5 shadow-sm backdrop-blur-sm">
                          <button
                            type="button"
                            title="恢复书籍"
                            aria-label="恢复书籍"
                            onClick={() => restoreBookMutation.mutate(book.id)}
                            className="flex size-7 cursor-pointer items-center justify-center rounded-full text-foreground hover:bg-foreground/10"
                          >
                            <RotateCcw className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            title="彻底删除"
                            aria-label="彻底删除"
                            onClick={() => setConfirmPermanentDelete(book)}
                            className="flex size-7 cursor-pointer items-center justify-center rounded-full text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      ) : (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label="书籍操作"
                              className="flex size-7 cursor-pointer items-center justify-center rounded-full bg-background/85 text-foreground shadow-xs ring-1 ring-black/8 backdrop-blur-sm transition-colors hover:bg-background"
                            >
                              <MoreHorizontal className="size-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() => {
                                setRenamingBook(book);
                                setRenameTitle(book.title);
                                setRenameAuthor(book.author);
                              }}
                            >
                              <Pencil />
                              编辑书名与作者
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() =>
                                updateBookMutation.mutate({
                                  id: book.id,
                                  input: { pinned: !book.pinnedAt },
                                })
                              }
                            >
                              {book.pinnedAt ? <PinOff /> : <Pin />}
                              {book.pinnedAt ? "取消置顶" : "置顶"}
                            </DropdownMenuItem>
                            {bookLists.length > 0 && (
                              <DropdownMenuSub>
                                <DropdownMenuSubTrigger>
                                  <FolderPlus className="size-4" />
                                  加入书单
                                </DropdownMenuSubTrigger>
                                <DropdownMenuSubContent className="max-h-64 overflow-y-auto">
                                  {bookLists.map((list) => {
                                    const inList = list.bookIds.includes(book.id);
                                    return (
                                      <DropdownMenuItem
                                        key={list.id}
                                        onClick={() =>
                                          toggleBookInListMutation.mutate({ list, bookId: book.id })
                                        }
                                      >
                                        <Check
                                          className={cn(
                                            "size-3.5",
                                            inList ? "opacity-100" : "opacity-0",
                                          )}
                                        />
                                        <span className="truncate">{list.name}</span>
                                      </DropdownMenuItem>
                                    );
                                  })}
                                </DropdownMenuSubContent>
                              </DropdownMenuSub>
                            )}
                            <DropdownMenuItem
                              onClick={() =>
                                updateBookMutation.mutate({
                                  id: book.id,
                                  input: { archived: !book.archivedAt },
                                })
                              }
                            >
                              <Archive />
                              {book.archivedAt ? "移出归档" : "归档"}
                            </DropdownMenuItem>
                            {book.kind === "epub" && (
                              <DropdownMenuItem onClick={() => void openShareModal(book)}>
                                <Share2 />
                                公开分享链接
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => setConfirmTrash(book)}
                            >
                              <Trash2 />
                              移入回收站
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  </div>

                  {/* Clean Editorial Metadata Beneath Cover */}
                  <div className="mt-2.5 min-w-0">
                    <h2 className="line-clamp-2 text-[13.5px] leading-[1.38] font-medium text-foreground">
                      {book.title}
                    </h2>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
                      <span className="truncate">{book.author || "未知作者"}</span>
                      {tab !== "trash" && (
                        <span className="shrink-0 tabular-nums opacity-75">
                          {pct === 0 ? "未读" : pct >= 100 ? "已读完" : `${pct}%`}
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Rename Book Dialog */}
      <Dialog open={Boolean(renamingBook)} onOpenChange={(o) => !o && setRenamingBook(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle>编辑书籍信息</DialogTitle>
          <div className="flex flex-col gap-3 pt-1">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted-foreground">书名</label>
              <Input value={renameTitle} onChange={(e) => setRenameTitle(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted-foreground">作者</label>
              <Input value={renameAuthor} onChange={(e) => setRenameAuthor(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" size="sm" onClick={() => setRenamingBook(null)}>
              取消
            </Button>
            <Button
              variant="accent"
              size="sm"
              disabled={!renameTitle.trim() || updateBookMutation.isPending}
              onClick={() => {
                if (!renamingBook) return;
                updateBookMutation.mutate(
                  {
                    id: renamingBook.id,
                    input: { title: renameTitle.trim(), author: renameAuthor.trim() },
                  },
                  {
                    onSuccess: () => {
                      toast.success("已更新书籍信息");
                      setRenamingBook(null);
                    },
                  },
                );
              }}
            >
              保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Share Book Dialog */}
      <Dialog open={Boolean(sharingBook)} onOpenChange={(o) => !o && setSharingBook(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle>公开分享《{sharingBook?.title}》</DialogTitle>
          <DialogDescription>
            持有链接的访客可查看封面与书目简介并下载 EPUB 原文件，不会暴露你的高亮、评论与 AI 对话。
          </DialogDescription>
          {shareLoading ? (
            <Skeleton className="h-9 w-full" />
          ) : shareToken ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={`${window.location.origin}/share/${shareToken}`}
                  className="font-mono text-xs"
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard.writeText(
                      `${window.location.origin}/share/${shareToken}`,
                    );
                    toast.success("已复制分享链接");
                  }}
                >
                  <Copy className="size-3.5" />
                  复制
                </Button>
              </div>
              <div className="flex justify-between">
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={async () => {
                    if (!sharingBook) return;
                    await api.revokeBookShare(sharingBook.id);
                    setShareToken(null);
                    toast.success("已取消分享");
                  }}
                >
                  取消分享
                </Button>
                <Button variant="outline" size="sm" onClick={() => setSharingBook(null)}>
                  完成
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setSharingBook(null)}>
                取消
              </Button>
              <Button
                variant="accent"
                size="sm"
                onClick={async () => {
                  if (!sharingBook) return;
                  setShareLoading(true);
                  try {
                    const res = await api.createBookShare(sharingBook.id);
                    setShareToken(res.token);
                    toast.success("已生成分享链接");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "生成失败");
                  } finally {
                    setShareLoading(false);
                  }
                }}
              >
                生成分享链接
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Book List Editor Dialog */}
      <Dialog open={listDialogOpen} onOpenChange={setListDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle>{editingList ? "编辑书单" : "新建书单"}</DialogTitle>
          <div className="flex flex-col gap-3 pt-1">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted-foreground">书单名称</label>
              <Input
                value={listName}
                onChange={(e) => setListName(e.target.value)}
                placeholder="例如：经济学精读"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted-foreground">说明（可选）</label>
              <Textarea
                value={listNote}
                onChange={(e) => setListNote(e.target.value)}
                placeholder="记录书单主题或阅读计划…"
                className="min-h-[64px]"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                收入书籍（已选 {listBookIds.length} 本）
              </label>
              <div className="editorial-scroll max-h-48 overflow-y-auto divide-y divide-border/50 rounded-lg border border-border/75">
                {books.length === 0 ? (
                  <p className="p-4 text-center text-xs text-muted-foreground">暂无可选书籍</p>
                ) : (
                  books.map((b) => {
                    const checked = listBookIds.includes(b.id);
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() =>
                          setListBookIds((prev) =>
                            checked ? prev.filter((id) => id !== b.id) : [...prev, b.id],
                          )
                        }
                        className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-xs transition-colors hover:bg-foreground/[0.03]"
                      >
                        <span className="truncate">{b.title}</span>
                        {checked && <Check className="size-3.5 shrink-0 text-foreground" />}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" size="sm" onClick={() => setListDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="accent"
              size="sm"
              disabled={!listName.trim() || saveListMutation.isPending}
              onClick={() => saveListMutation.mutate()}
            >
              保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(confirmTrash)}
        onOpenChange={(o) => !o && setConfirmTrash(null)}
        title={`将《${confirmTrash?.title}》移入回收站？`}
        description="书籍文件、高亮、评论和对话将被保留 30 天，期间可随时恢复。"
        confirmLabel="移入回收站"
        destructive
        loading={trashBookMutation.isPending}
        onConfirm={() => confirmTrash && trashBookMutation.mutate(confirmTrash.id)}
      />

      <ConfirmDialog
        open={Boolean(confirmPermanentDelete)}
        onOpenChange={(o) => !o && setConfirmPermanentDelete(null)}
        title={`彻底删除《${confirmPermanentDelete?.title}》？`}
        description="将永久清除 EPUB 文件以及该书的所有高亮、评论、讨论、思维导图和 AI 对话，此操作不可撤销。"
        confirmLabel="彻底删除"
        destructive
        loading={deleteBookMutation.isPending}
        onConfirm={() =>
          confirmPermanentDelete && deleteBookMutation.mutate(confirmPermanentDelete.id)
        }
      />
    </div>
  );
}
