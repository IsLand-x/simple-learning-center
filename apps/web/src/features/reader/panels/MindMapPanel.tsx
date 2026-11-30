import dagre from "@dagrejs/dagre";
import type { BookItem, ChapterMindMap, MindMapNode, TocItem } from "@learning-center/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Background,
  Controls,
  ReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Loader2, Maximize2, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  queryKeys,
  useAiProvidersQuery,
  useMindMapsQuery,
  usePreferencesQuery,
} from "@/hooks/useQueries";
import { api } from "@/lib/api";

function flattenTocItems(items: TocItem[], depth = 0): Array<{ id: string; label: string; depth: number }> {
  const out: Array<{ id: string; label: string; depth: number }> = [];
  for (const item of items) {
    out.push({ id: item.id, label: item.label, depth });
    if (item.subitems?.length) out.push(...flattenTocItems(item.subitems, depth + 1));
  }
  return out;
}

function buildDagreGraph(mindMap: ChapterMindMap): { nodes: Node[]; edges: Edge[] } {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "LR", ranksep: 64, nodesep: 24 });

  for (const n of mindMap.nodes) {
    g.setNode(n.id, { width: 212, height: 52 });
  }
  const edges: Edge[] = [];
  for (const n of mindMap.nodes) {
    if (n.parentId) {
      g.setEdge(n.parentId, n.id);
      edges.push({
        id: `${n.parentId}->${n.id}`,
        source: n.parentId,
        target: n.id,
        type: "smoothstep",
        style: {
          stroke: "var(--muted-foreground)",
          strokeOpacity: 0.42,
          strokeWidth: 1.4,
        },
      });
    }
  }
  dagre.layout(g);

  const nodes: Node[] = mindMap.nodes.map((n) => {
    const pos = g.node(n.id);
    const isRoot = n.parentId === null;
    return {
      id: n.id,
      position: { x: (pos?.x ?? 0) - 106, y: (pos?.y ?? 0) - 26 },
      data: { label: n.title, raw: n },
      style: {
        width: 212,
        fontSize: "12.5px",
        lineHeight: 1.4,
        fontWeight: isRoot ? 500 : 400,
        padding: "8px 12px",
        borderRadius: "10px",
        border: isRoot ? "1px solid var(--foreground)" : "1px solid var(--border)",
        background: isRoot ? "var(--foreground)" : "var(--card)",
        color: isRoot ? "var(--background)" : "var(--foreground)",
        boxShadow: isRoot
          ? "0 6px 16px -6px rgba(0, 0, 0, 0.22)"
          : "0 1px 2px rgba(0, 0, 0, 0.04)",
      },
    };
  });
  return { nodes, edges };
}

export function MindMapPanel({
  book,
  currentChapter,
  onJumpToTarget,
}: {
  book: BookItem;
  currentChapter?: string;
  onJumpToTarget: (target: string) => void;
}) {
  const qc = useQueryClient();
  const chapters = useMemo(() => flattenTocItems(book.toc), [book.toc]);
  const matchedChapterId = useMemo(() => {
    if (!currentChapter) return "";
    const target = currentChapter.trim().toLowerCase();
    return chapters.find((c) => c.label.trim().toLowerCase() === target)?.id ?? "";
  }, [chapters, currentChapter]);

  const userPickedChapterRef = useRef(false);
  const [chapterId, setChapterId] = useState(matchedChapterId || chapters[0]?.id || "");
  const [generatingStage, setGeneratingStage] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<MindMapNode | null>(null);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);

  useEffect(() => {
    if (!userPickedChapterRef.current && matchedChapterId) {
      setChapterId(matchedChapterId);
    }
  }, [matchedChapterId]);

  const mindMapsQuery = useMindMapsQuery(book.id);
  const providersQuery = useAiProvidersQuery();
  const prefsQuery = usePreferencesQuery();

  const mindMaps = mindMapsQuery.data ?? [];
  const activeMindMap = mindMaps.find((m) => m.chapterId === chapterId) ?? mindMaps[0] ?? null;
  const graph = useMemo(
    () => (activeMindMap ? buildDagreGraph(activeMindMap) : null),
    [activeMindMap],
  );

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteMindMap(book.id, id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.mindMaps(book.id) });
      setSelectedNode(null);
      toast.success("已删除思维导图");
    },
  });

  const handleGenerate = async () => {
    const providers = providersQuery.data ?? [];
    const aiPrefs = prefsQuery.data?.aiPreferences;
    const provider =
      providers.find((p) => p.id === aiPrefs?.providerId) ?? providers[0];
    const model =
      (aiPrefs?.model && provider?.models.includes(aiPrefs.model) ? aiPrefs.model : provider?.models[0]) ??
      "";
    if (!provider || !model) {
      toast.error("请先在设置页配置 AI 模型");
      return;
    }
    if (!chapterId) {
      toast.error("请选择章节");
      return;
    }
    setGeneratingStage("正在提交导图生成任务…");
    try {
      const job = await api.startAiJob({
        bookId: book.id,
        providerId: provider.id,
        model,
        reasoningEffort: aiPrefs?.reasoningEffort ?? "auto",
        purpose: "mindmap",
        chapterId,
        currentText: "",
      });
      api.subscribeAiJob(job.id, (snapshot) => {
        if (["queued", "running"].includes(snapshot.status)) {
          setGeneratingStage(snapshot.content || "正在分析章节…");
        } else {
          setGeneratingStage(null);
          void qc.invalidateQueries({ queryKey: queryKeys.mindMaps(book.id) });
          if (snapshot.status === "completed") {
            toast.success("思维导图生成完成");
          } else if (snapshot.error) {
            toast.error(snapshot.error);
          }
        }
      });
    } catch (err) {
      setGeneratingStage(null);
      toast.error(err instanceof Error ? err.message : "生成失败");
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Compact Chapter Picker & Action Toolbar */}
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border/55 px-3 py-2">
        <Select
          value={chapterId}
          onValueChange={(val) => {
            userPickedChapterRef.current = true;
            setChapterId(val);
          }}
        >
          <SelectTrigger className="h-8 flex-1 text-xs">
            <SelectValue placeholder="选择章节" />
          </SelectTrigger>
          <SelectContent>
            {chapters.map((ch) => (
              <SelectItem key={ch.id} value={ch.id}>
                {"　".repeat(Math.min(3, ch.depth))}
                {ch.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="accent"
          size="xs"
          disabled={Boolean(generatingStage) || !chapterId}
          onClick={() => void handleGenerate()}
        >
          {generatingStage ? (
            <Loader2 className="size-3 animate-spin" />
          ) : (
            <Sparkles className="size-3" />
          )}
          生成
        </Button>
        {graph && (
          <Button
            variant="ghost"
            size="icon-sm"
            title="全屏查看导图"
            className="shrink-0 text-muted-foreground hover:text-foreground"
            onClick={() => setFullscreenOpen(true)}
          >
            <Maximize2 className="size-3.5" />
          </Button>
        )}
        {activeMindMap && (
          <Button
            variant="ghost"
            size="icon-sm"
            title="删除当前导图"
            className="shrink-0 text-muted-foreground hover:text-destructive"
            onClick={() => deleteMutation.mutate(activeMindMap.id)}
          >
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>

      {generatingStage && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border/45 bg-foreground/[0.025] px-3.5 py-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          <span>{generatingStage}</span>
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {graph ? (
          <ReactFlow
            nodes={graph.nodes}
            edges={graph.edges}
            fitView
            onNodeClick={(_, node) => {
              const raw = (node.data as { raw?: MindMapNode }).raw;
              setSelectedNode(raw ?? null);
            }}
          >
            <Background gap={24} size={1} color="var(--border)" />
            <Controls showInteractive={false} />
          </ReactFlow>
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <p className="text-xs leading-relaxed text-muted-foreground">
              选择任意章节并点击「生成」，提炼带原文出处的章节观点导图
            </p>
          </div>
        )}
      </div>

      {selectedNode && selectedNode.sources.length > 0 && (
        <div className="editorial-scroll max-h-44 shrink-0 overflow-y-auto border-t border-border/65 bg-background px-4 py-3 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <p className="font-editorial-serif text-[13.5px] font-medium leading-snug text-foreground">
              {selectedNode.title}
            </p>
            <button
              type="button"
              aria-label="关闭原文出处"
              onClick={() => setSelectedNode(null)}
              className="shrink-0 cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <div className="space-y-2">
            {selectedNode.sources.map((src, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onJumpToTarget(src.cfi || src.href)}
                className="block w-full cursor-pointer border-l-2 border-editorial-amber/70 py-0.5 pl-2.5 text-left text-xs transition-colors hover:bg-foreground/[0.025]"
              >
                <p className="line-clamp-2 font-editorial-serif leading-relaxed text-foreground">
                  “{src.quote}”
                </p>
                <p className="mt-1 text-[10.5px] text-muted-foreground">
                  {src.chapter} · 点击跳转
                </p>
              </button>
            ))}
          </div>
        </div>
      )}
      {/* Fullscreen MindMap Dialog */}
      <Dialog open={fullscreenOpen} onOpenChange={setFullscreenOpen}>
        <DialogContent className="flex h-[84vh] max-w-5xl flex-col gap-3">
          <DialogTitle className="font-editorial-serif">
            {activeMindMap?.chapterTitle || "章节思维导图"}
          </DialogTitle>
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border border-border/70">
            {graph && (
              <ReactFlow
                nodes={graph.nodes}
                edges={graph.edges}
                fitView
                onNodeClick={(_, node) => {
                  const raw = (node.data as { raw?: MindMapNode }).raw;
                  if (raw?.sources?.[0]) {
                    setSelectedNode(raw);
                    setFullscreenOpen(false);
                  }
                }}
              >
                <Background gap={24} size={1} color="var(--border)" />
                <Controls showInteractive={false} />
              </ReactFlow>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
