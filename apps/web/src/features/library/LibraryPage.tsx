import type { BookItem, BookList } from "@learning-center/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  BookOpen,
  BookPlus,
  Check,
  Copy,
  FolderPlus,
  Library,
  Loader2,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  queryKeys,
  useBookListsQuery,
  useBooksQuery,
  useTrashBooksQuery,
} from "@/hooks/useQueries";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

type ShelfTab = "reading" | "archived" | "lists" | "trash";

function formatFileSize(bytes: number) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function LibraryPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<ShelfTab>("reading");
  const [search, setSearch] = useState("");
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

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
      toast.success("已添加示范书");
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
      toast.success("已彻底删除书籍及所有关联记录");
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

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matchQuery = (b: BookItem) =>
      !q || b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q);

    if (tab === "trash") return trashBooks.filter(matchQuery);
    if (tab === "archived") return books.filter((b) => Boolean(b.archivedAt) && matchQuery(b));
    if (tab === "lists") {
      if (!selectedListId) return [];
      const list = bookLists.find((l) => l.id === selectedListId);
      if (!list) return [];
      const byId = new Map(books.map((b) => [b.id, b]));
      return list.bookIds
        .map((id) => byId.get(id))
        .filter((b): b is BookItem => b !== undefined && matchQuery(b));
    }
    return books.filter((b) => !b.archivedAt && matchQuery(b));
  }, [books, trashBooks, bookLists, tab, selectedListId, search]);

  const activeList = bookLists.find((l) => l.id === selectedListId) ?? null;

  return (
    <div className="h-full overflow-y-auto bg-background">
      <div className="mx-auto max-w-[1180px] px-4 py-5 md:px-7 md:py-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">书架</h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              共 {books.filter((b) => !b.archivedAt).length} 本在读书籍
              {bookLists.length > 0 ? ` · ${bookLists.length} 个书单` : ""}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".epub,application/epub+zip"
              multiple
              className="hidden"
              onChange={(e) => void handleFilesSelected(e.target.files)}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={createDemoMutation.isPending}
              onClick={() => createDemoMutation.mutate()}
            >
              <Sparkles className="size-3.5" />
              示范书
            </Button>
            <Button
              variant="accent"
              size="sm"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Upload className="size-3.5" />
              )}
              {uploading ? "导入中…" : "导入 EPUB"}
            </Button>
          </div>
        </div>

        {/* Filter Bar + Search */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-1 rounded-lg bg-muted p-0.5">
            {(
              [
                { id: "reading", label: "在读" },
                { id: "archived", label: "已归档" },
                { id: "lists", label: "书单" },
                { id: "trash", label: "回收站" },
              ] as const
            ).map((item) => (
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
                  "h-7 cursor-pointer rounded-md px-3 text-xs font-medium transition-all",
                  tab === item.id
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索书名或作者…"
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>

        {/* Book Lists Navigation Bar */}
        {tab === "lists" && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {bookLists.map((list) => (
              <button
                key={list.id}
                type="button"
                onClick={() => setSelectedListId(list.id)}
                className={cn(
                  "flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
                  selectedListId === list.id
                    ? "border-foreground/30 bg-accent text-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted",
                )}
              >
                <Library className="size-3.5" />
                <span>{list.name}</span>
                <span className="text-[11px] opacity-65">{list.bookIds.length}</span>
              </button>
            ))}
            <Button
              variant="outline"
              size="xs"
              className="rounded-full"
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
              <div className="ml-auto flex items-center gap-1.5">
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
                  编辑书单
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  className="text-destructive hover:text-destructive"
                  onClick={() => deleteListMutation.mutate(activeList.id)}
                >
                  <Trash2 className="size-3.5" />
                  删除
                </Button>
              </div>
            )}
          </div>
        )}

        {tab === "lists" && activeList?.note && (
          <p className="mt-2 text-xs text-muted-foreground">{activeList.note}</p>
        )}

        {/* Loading state */}
        {(booksQuery.isLoading || (tab === "trash" && trashQuery.isLoading)) && (
          <div className="mt-5 grid grid-cols-2 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-44 rounded-lg" />
            ))}
          </div>
        )}

        {/* Empty state */}
        {!booksQuery.isLoading && filteredBooks.length === 0 && (
          <div className="flex min-h-[340px] flex-col items-center justify-center text-center">
            <BookOpen className="mb-3 size-9 text-muted-foreground/45 stroke-[1.5]" />
            <p className="text-sm font-medium text-foreground">
              {tab === "trash"
                ? "回收站为空"
                : tab === "archived"
                  ? "暂无已归档书籍"
                  : tab === "lists"
                    ? bookLists.length === 0
                      ? "还没有创建书单"
                      : "该书单暂未添加书籍"
                    : search
                      ? "没有匹配的书籍"
                      : "书架还是空的"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {tab === "reading" && !search
                ? "导入本地 EPUB 电子书，或打开示范书开始体验"
                : tab === "trash"
                  ? "移入回收站的书籍会保留 30 天，期间可随时恢复"
                  : ""}
            </p>
            {tab === "reading" && !search && (
              <div className="mt-4 flex gap-2">
                <Button variant="accent" size="sm" onClick={() => fileInputRef.current?.click()}>
                  <BookPlus className="size-3.5" />
                  导入第一本 EPUB
                </Button>
                <Button variant="outline" size="sm" onClick={() => createDemoMutation.mutate()}>
                  打开示范书
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Books Grid: 2-column cover flow on mobile, rich cards on desktop */}
        {filteredBooks.length > 0 && (
          <div className="mt-5 grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-2 md:gap-4 lg:grid-cols-3">
            {filteredBooks.map((book) => {
              const coverSrc = book.coverDataUrl || book.coverUrl || undefined;
              const pct = Math.min(100, Math.max(0, Math.round(book.progress)));
              return (
                <article
                  key={book.id}
                  onClick={() => {
                    if (tab !== "trash") navigate(`/books/${book.id}`);
                  }}
                  className={cn(
                    "group flex flex-col md:flex-row md:min-h-[172px] md:gap-4 md:rounded-lg md:border md:border-border md:bg-card md:p-4 transition-colors",
                    tab !== "trash" && "cursor-pointer md:hover:bg-muted/40",
                  )}
                >
                  {/* Cover */}
                  <div className="book-cover-spine relative aspect-[3/4] w-full shrink-0 overflow-hidden border border-border/80 bg-muted md:h-[140px] md:w-[100px] md:aspect-auto">
                    {coverSrc ? (
                      <img
                        src={coverSrc}
                        alt={book.title}
                        loading="lazy"
                        className="size-full object-cover"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = "none";
                        }}
                      />
                    ) : null}
                    <div className="flex size-full flex-col justify-between p-2.5 text-muted-foreground">
                      <BookOpen className="size-4 opacity-50" />
                      <span className="line-clamp-3 text-[11px] leading-snug font-medium text-foreground/80">
                        {book.title}
                      </span>
                    </div>
                    {book.pinnedAt && tab !== "trash" && (
                      <span className="absolute top-1.5 left-1.5 rounded bg-background/90 p-1 text-foreground shadow-xs">
                        <Pin className="size-3" />
                      </span>
                    )}
                  </div>

                  {/* Metadata */}
                  <div className="mt-2 flex min-w-0 flex-1 flex-col justify-between md:mt-0">
                    <div className="min-w-0">
                      <div className="flex items-start justify-between gap-1">
                        <h2 className="line-clamp-2 text-[13.5px] leading-snug font-semibold text-foreground md:text-[14.5px]">
                          {book.title}
                        </h2>

                        {/* Card actions */}
                        <div onClick={(e) => e.stopPropagation()}>
                          {tab === "trash" ? (
                            <div className="flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                title="恢复书籍"
                                aria-label="恢复书籍"
                                onClick={() => restoreBookMutation.mutate(book.id)}
                              >
                                <RotateCcw className="size-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="text-destructive hover:text-destructive"
                                title="彻底删除"
                                aria-label="彻底删除"
                                onClick={() => setConfirmPermanentDelete(book)}
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label="更多操作"
                                  className="shrink-0 opacity-70 hover:opacity-100"
                                >
                                  <MoreHorizontal className="size-4" />
                                </Button>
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

                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {book.author || "未知作者"}
                      </p>
                      {book.currentChapter && (
                        <p className="mt-1.5 hidden truncate text-[11.5px] text-muted-foreground/85 md:block">
                          {book.currentChapter}
                        </p>
                      )}
                    </div>

                    <div className="mt-2 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between text-[11px] tabular-nums text-muted-foreground">
                        <span>阅读进度 {pct}%</span>
                        {book.fileSize > 0 && (
                          <span className="hidden md:inline">{formatFileSize(book.fileSize)}</span>
                        )}
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-[#2383e2] transition-all dark:bg-blue-400"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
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
        <DialogContent className="max-w-md">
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
        <DialogContent className="max-w-md">
          <DialogTitle>公开分享《{sharingBook?.title}》</DialogTitle>
          <DialogDescription>
            持有分享链接的访客可查看封面与简介并下载 EPUB 原文件，不会暴露你的高亮、评论与 AI 对话。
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
        <DialogContent className="max-w-md">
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
                包含书籍（已选 {listBookIds.length} 本）
              </label>
              <div className="max-h-48 overflow-y-auto rounded-md border border-border p-1">
                {books.length === 0 ? (
                  <p className="p-3 text-center text-xs text-muted-foreground">暂无可选书籍</p>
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
                        className="flex w-full cursor-pointer items-center justify-between rounded px-2 py-1.5 text-left text-xs hover:bg-muted"
                      >
                        <span className="truncate">{b.title}</span>
                        {checked && <Check className="size-3.5 shrink-0 text-[#2383e2]" />}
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

      {/* Trash Confirm */}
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

      {/* Permanent Delete Confirm */}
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
