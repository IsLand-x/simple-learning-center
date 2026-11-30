import type { BookResourceItem, ReadingSession } from "@learning-center/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Clock, Image as ImageIcon, Loader2, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { queryKeys } from "@/hooks/useQueries";
import { api } from "@/lib/api";

export function ResourcesPanel({
  bookId,
  resources,
}: {
  bookId: string;
  resources: BookResourceItem[];
}) {
  const qc = useQueryClient();
  const removeMutation = useMutation({
    mutationFn: (imageId: string) => api.removeBookResource(bookId, imageId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.resources(bookId) });
      toast.success("已从资源库移除");
    },
  });

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-11 shrink-0 items-center border-b border-border px-3">
        <ImageIcon className="mr-1.5 size-4 text-muted-foreground" />
        <span className="text-[13px] font-medium">图示资源（{resources.length}）</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-3">
        {resources.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center text-muted-foreground">
            <ImageIcon className="mb-2 size-7 opacity-40" />
            <p className="text-xs">AI 生成的图示与知识地图可收藏于此</p>
          </div>
        ) : (
          resources.map((res) => (
            <div key={res.imageId} className="overflow-hidden rounded-lg border border-border bg-card">
              <a href={res.url} target="_blank" rel="noopener noreferrer">
                <img src={res.url} alt={res.title} className="max-h-48 w-full object-contain bg-muted/30" />
              </a>
              <div className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="truncate text-xs font-medium">{res.title}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => removeMutation.mutate(res.imageId)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function SearchPanel({
  bookId,
  onJumpToTarget,
}: {
  bookId: string;
  onJumpToTarget: (target: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<
    Array<{ passageId: string; chapter: string; href: string; cfi?: string; text: string }>
  >([]);
  const [error, setError] = useState<string | null>(null);

  const handleSearch = async () => {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setError(null);
    try {
      const res = await api.searchBook(bookId, q, 20);
      setResults(res.matches);
    } catch (err) {
      setError(err instanceof Error ? err.message : "搜索失败");
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-11 shrink-0 items-center border-b border-border px-3">
        <Search className="mr-1.5 size-4 text-muted-foreground" />
        <span className="text-[13px] font-medium">全书检索</span>
      </div>
      <div className="flex shrink-0 gap-2 border-b border-border p-2.5">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void handleSearch()}
          placeholder="输入关键词搜索全书…"
          className="h-8 text-xs"
        />
        <Button variant="accent" size="xs" disabled={searching} onClick={() => void handleSearch()}>
          {searching ? <Loader2 className="size-3 animate-spin" /> : "搜索"}
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-2">
        {error && <p className="text-xs text-destructive">{error}</p>}
        {results.length === 0 && !error ? (
          <p className="py-10 text-center text-xs text-muted-foreground">
            输入关键词检索本书已建立的正文分段索引
          </p>
        ) : (
          results.map((r) => (
            <button
              key={r.passageId}
              type="button"
              onClick={() => onJumpToTarget(r.cfi || r.href)}
              className="block w-full cursor-pointer rounded-lg border border-border bg-card p-2.5 text-left transition-colors hover:bg-muted/40"
            >
              <p className="text-[11px] font-medium text-muted-foreground">{r.chapter}</p>
              <p className="mt-1 line-clamp-4 text-xs leading-relaxed text-foreground">{r.text}</p>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

export function TrajectoryPanel({ sessions }: { sessions: ReadingSession[] }) {
  const totalMs = sessions.reduce((acc, s) => acc + s.durationMs, 0);
  const totalMins = Math.round(totalMs / 60_000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-11 shrink-0 items-center border-b border-border px-3">
        <Clock className="mr-1.5 size-4 text-muted-foreground" />
        <span className="text-[13px] font-medium">阅读轨迹</span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="text-[11px] text-muted-foreground">累计阅读时长</p>
            <p className="mt-1 text-base font-semibold tabular-nums">
              {hours > 0 ? `${hours} 小时 ${mins} 分钟` : `${mins} 分钟`}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="text-[11px] text-muted-foreground">阅读次数</p>
            <p className="mt-1 text-base font-semibold tabular-nums">{sessions.length} 次</p>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-xs font-medium text-muted-foreground">最近记录</h3>
          {sessions.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">暂无阅读记录</p>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded-md border border-border/70 px-3 py-2 text-xs"
              >
                <span className="text-muted-foreground tabular-nums">
                  {new Date(s.startedAt).toLocaleString("zh-CN", {
                    month: "2-digit",
                    day: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <span className="font-medium tabular-nums">
                  {Math.max(1, Math.round(s.durationMs / 60_000))} 分钟
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
