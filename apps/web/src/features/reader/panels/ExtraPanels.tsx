import type { BookResourceItem, ReadingSession } from "@learning-center/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { queryKeys } from "@/hooks/useQueries";
import { api } from "@/lib/api";

function highlightMatches(text: string, query: string) {
  const trimmed = query.trim();
  if (!trimmed) return text;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return parts.map((part, idx) =>
    part.toLowerCase() === trimmed.toLowerCase() ? (
      <mark key={idx} className="rounded-[2px] bg-editorial-amber-soft px-0.5 text-foreground">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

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
      {resources.length > 0 && (
        <div className="flex h-8 shrink-0 items-center border-b border-border/45 px-4 text-[11px] text-muted-foreground/75">
          共 {resources.length} 张图示
        </div>
      )}
      <div className="editorial-scroll min-h-0 flex-1 overflow-y-auto p-3.5">
        {resources.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <p className="text-xs leading-relaxed text-muted-foreground">
              伴读生成的概念图示与知识地图，点击预览后可收藏于此
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {resources.map((res) => (
              <figure key={res.imageId} className="group flex flex-col">
                <a
                  href={res.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block overflow-hidden rounded-lg border border-border/60 bg-foreground/[0.02] transition-opacity hover:opacity-90"
                >
                  <img
                    src={res.url}
                    alt={res.title}
                    className="aspect-[4/3] w-full object-contain p-1.5"
                  />
                </a>
                <figcaption className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                  <span className="truncate text-[11.5px] text-foreground/85">{res.title}</span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="移除图示"
                    className="size-6 shrink-0 text-muted-foreground hover:text-destructive md:opacity-0 md:group-hover:opacity-100"
                    onClick={() => removeMutation.mutate(res.imageId)}
                  >
                    <Trash2 className="size-3" />
                  </Button>
                </figcaption>
              </figure>
            ))}
          </div>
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
  const [activeQuery, setActiveQuery] = useState("");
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
    setActiveQuery(q);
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
      <div className="flex shrink-0 items-center gap-2 border-b border-border/55 px-3 py-2.5">
        <div className="flex h-8 flex-1 items-center gap-2 rounded-lg border border-border/80 bg-foreground/[0.02] px-2.5 focus-within:border-foreground/35">
          <Search className="size-3.5 shrink-0 text-muted-foreground/70" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void handleSearch()}
            placeholder="输入关键词检索全书…"
            className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground/65"
          />
        </div>
        <Button variant="accent" size="xs" disabled={searching} onClick={() => void handleSearch()}>
          {searching ? <Loader2 className="size-3 animate-spin" /> : "检索"}
        </Button>
      </div>

      <div className="editorial-scroll min-h-0 flex-1 overflow-y-auto">
        {error && <p className="px-4 py-3 text-xs text-destructive">{error}</p>}
        {results.length === 0 && !error ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <p className="text-xs leading-relaxed text-muted-foreground">
              {activeQuery
                ? `未找到包含「${activeQuery}」的段落`
                : "输入关键词检索本书已建立的正文分段索引"}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/55">
            {results.map((r) => (
              <button
                key={r.passageId}
                type="button"
                onClick={() => onJumpToTarget(r.cfi || r.href)}
                className="block w-full cursor-pointer px-4 py-3 text-left transition-colors hover:bg-foreground/[0.025]"
              >
                <p className="text-[11px] font-medium text-muted-foreground/80">{r.chapter}</p>
                <p className="mt-1 line-clamp-4 font-editorial-serif text-[13px] leading-relaxed text-foreground">
                  {highlightMatches(r.text, activeQuery)}
                </p>
              </button>
            ))}
          </div>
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
      {/* Unboxed Editorial Stats Strip */}
      <div className="grid shrink-0 grid-cols-2 divide-x divide-border/55 border-b border-border/55 py-4">
        <div className="px-4">
          <p className="text-[11px] text-muted-foreground/80">累计阅读时长</p>
          <p className="mt-1 font-editorial-serif text-xl font-medium tabular-nums text-foreground">
            {hours > 0 ? `${hours}h ${mins}m` : `${mins} 分钟`}
          </p>
        </div>
        <div className="px-4">
          <p className="text-[11px] text-muted-foreground/80">阅读次数</p>
          <p className="mt-1 font-editorial-serif text-xl font-medium tabular-nums text-foreground">
            {sessions.length} 次
          </p>
        </div>
      </div>

      <div className="editorial-scroll min-h-0 flex-1 overflow-y-auto">
        {sessions.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <p className="text-xs text-muted-foreground">暂无阅读记录</p>
          </div>
        ) : (
          <div className="divide-y divide-border/50">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between px-4 py-2.5 text-xs transition-colors hover:bg-foreground/[0.02]"
              >
                <span className="tabular-nums text-muted-foreground">
                  {new Date(s.startedAt).toLocaleString("zh-CN", {
                    month: "2-digit",
                    day: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <span className="font-medium tabular-nums text-foreground">
                  {Math.max(1, Math.round(s.durationMs / 60_000))} 分钟
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
