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
import { Loader2, Network, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
  g.setGraph({ rankdir: "LR", ranksep: 60, nodesep: 24 });

  for (const n of mindMap.nodes) {
    g.setNode(n.id, { width: 210, height: 52 });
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
      });
    }
  }
  dagre.layout(g);

  const nodes: Node[] = mindMap.nodes.map((n) => {
    const pos = g.node(n.id);
    return {
      id: n.id,
      position: { x: (pos?.x ?? 0) - 105, y: (pos?.y ?? 0) - 26 },
      data: { label: n.title, raw: n },
      style: {
        width: 210,
        fontSize: "12px",
        padding: "8px 10px",
        borderRadius: "8px",
        border: "1px solid var(--border)",
        background: n.parentId === null ? "var(--accent)" : "var(--card)",
        color: "var(--foreground)",
      },
    };
  });
  return { nodes, edges };
}

export function MindMapPanel({
  book,
  onJumpToTarget,
}: {
  book: BookItem;
  onJumpToTarget: (target: string) => void;
}) {
  const qc = useQueryClient();
  const chapters = useMemo(() => flattenTocItems(book.toc), [book.toc]);
  const [chapterId, setChapterId] = useState(chapters[0]?.id ?? "");
  const [generatingStage, setGeneratingStage] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<MindMapNode | null>(null);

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
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-border px-3">
        <div className="flex items-center gap-1.5">
          <Network className="size-4 text-muted-foreground" />
          <span className="text-[13px] font-medium">章节思维导图</span>
        </div>
        {activeMindMap && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-destructive"
            onClick={() => deleteMutation.mutate(activeMindMap.id)}
          >
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b border-border p-2.5">
        <Select value={chapterId} onValueChange={setChapterId}>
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
      </div>

      {generatingStage && (
        <div className="flex shrink-0 items-center gap-2 bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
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
            <Background />
            <Controls showInteractive={false} />
          </ReactFlow>
        ) : (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center text-muted-foreground">
            <Network className="mb-2 size-7 opacity-40" />
            <p className="text-xs">选择一个章节并点击「生成」，提炼带原文出处的观点导图</p>
          </div>
        )}
      </div>

      {selectedNode && selectedNode.sources.length > 0 && (
        <div className="max-h-40 shrink-0 overflow-y-auto border-t border-border bg-card p-3 space-y-2">
          <p className="text-xs font-semibold">{selectedNode.title}</p>
          {selectedNode.sources.map((src, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onJumpToTarget(src.cfi || src.href)}
              className="block w-full cursor-pointer rounded border border-border/70 bg-muted/40 p-2 text-left text-xs hover:bg-muted"
            >
              <p className="line-clamp-2 text-foreground">“{src.quote}”</p>
              <p className="mt-1 text-[10.5px] text-muted-foreground">{src.chapter} · 点击跳转</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
