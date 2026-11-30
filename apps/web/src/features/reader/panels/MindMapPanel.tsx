import dagre from "@dagrejs/dagre";
import type { BookItem, ChapterMindMap, MindMapNode, TocItem } from "@learning-center/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Background,
  Controls,
  Position,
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

function estimateNodeSize(title: string, isRoot: boolean): { width: number; height: number } {
  const width = isRoot ? 228 : 224;
  // Approximate CJK/Latin visual character count per line inside 200px inner box
  let units = 0;
  for (const ch of title) {
    units += ch.charCodeAt(0) > 255 ? 1 : 0.56;
  }
  const charsPerLine = isRoot ? 13 : 14;
  const lines = Math.max(1, Math.ceil(units / charsPerLine));
  const height = Math.max(42, 20 + lines * 19);
  return { width, height };
}

function buildDagreGraph(
  mindMap: ChapterMindMap,
  selectedNodeId?: string | null,
): { nodes: Node[]; edges: Edge[] } {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "LR", ranksep: 68, nodesep: 20, marginx: 24, marginy: 24 });

  const parentMap = new Map<string, string | null>();
  const hasChildren = new Set<string>();
  for (const n of mindMap.nodes) {
    parentMap.set(n.id, n.parentId);
    if (n.parentId) hasChildren.add(n.parentId);
  }

  const getDepth = (id: string): number => {
    let d = 0;
    let cur = parentMap.get(id) ?? null;
    const seen = new Set<string>([id]);
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      d += 1;
      cur = parentMap.get(cur) ?? null;
    }
    return d;
  };

  const sizeMap = new Map<string, { width: number; height: number }>();
  for (const n of mindMap.nodes) {
    const size = estimateNodeSize(n.title, n.parentId === null);
    sizeMap.set(n.id, size);
    g.setNode(n.id, size);
  }

  const edges: Edge[] = [];
  for (const n of mindMap.nodes) {
    if (n.parentId) {
      g.setEdge(n.parentId, n.id);
      const isPrimaryBranch = parentMap.get(n.parentId) === null;
      edges.push({
        id: `${n.parentId}->${n.id}`,
        source: n.parentId,
        target: n.id,
        type: "default",
        style: {
          stroke: isPrimaryBranch ? "var(--editorial-amber)" : "var(--muted-foreground)",
          strokeOpacity: isPrimaryBranch ? 0.52 : 0.36,
          strokeWidth: isPrimaryBranch ? 1.75 : 1.35,
        },
      });
    }
  }
  dagre.layout(g);

  const nodes: Node[] = mindMap.nodes.map((n) => {
    const pos = g.node(n.id);
    const size = sizeMap.get(n.id) ?? { width: 224, height: 48 };
    const depth = getDepth(n.id);
    const isRoot = depth === 0;
    const isBranch = depth === 1;
    const isSelected = selectedNodeId === n.id;
    const isLeaf = !hasChildren.has(n.id);

    return {
      id: n.id,
      type: isRoot ? "input" : isLeaf ? "output" : "default",
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      position: { x: (pos?.x ?? 0) - size.width / 2, y: (pos?.y ?? 0) - size.height / 2 },
      data: { label: n.title, raw: n },
      style: {
        width: size.width,
        fontSize: isRoot ? "13px" : "12.5px",
        lineHeight: 1.45,
        textAlign: isRoot ? "center" : "left",
        fontWeight: isRoot ? 600 : isBranch ? 500 : 400,
        padding: isRoot ? "10px 14px" : "8px 12px",
        borderRadius: isRoot ? "11px" : "9px",
        borderTop: isRoot
          ? "1px solid var(--foreground)"
          : isSelected
            ? "1.5px solid var(--editorial-amber)"
            : "1px solid var(--border)",
        borderRight: isRoot
          ? "1px solid var(--foreground)"
          : isSelected
            ? "1.5px solid var(--editorial-amber)"
            : "1px solid var(--border)",
        borderBottom: isRoot
          ? "1px solid var(--foreground)"
          : isSelected
            ? "1.5px solid var(--editorial-amber)"
            : "1px solid var(--border)",
        borderLeft: isRoot
          ? "1px solid var(--foreground)"
          : isSelected
            ? "1.5px solid var(--editorial-amber)"
            : isBranch
              ? "3px solid var(--editorial-amber)"
              : "1px solid var(--border)",
        background: isRoot ? "var(--foreground)" : "var(--card)",
        color: isRoot ? "var(--background)" : "var(--foreground)",
        boxShadow: isRoot
          ? "0 6px 18px -6px rgba(0, 0, 0, 0.24)"
          : isSelected
            ? "0 0 0 3px color-mix(in oklch, var(--editorial-amber) 16%, transparent)"
            : "0 1px 2px rgba(0, 0, 0, 0.04)",
        cursor: "pointer",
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
    () => (activeMindMap ? buildDagreGraph(activeMindMap, selectedNode?.id) : null),
    [activeMindMap, selectedNode?.id],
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

      <div className="mindmap-flow relative min-h-0 flex-1">
        {graph ? (
          <ReactFlow
            key={activeMindMap?.id}
            nodes={graph.nodes}
            edges={graph.edges}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.25}
            maxZoom={1.8}
            nodesDraggable={false}
            nodesConnectable={false}
            proOptions={{ hideAttribution: true }}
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
          <div className="mindmap-flow relative min-h-0 flex-1 overflow-hidden rounded-lg border border-border/70">
            {graph && (
              <ReactFlow
                key={`fs-${activeMindMap?.id}`}
                nodes={graph.nodes}
                edges={graph.edges}
                fitView
                fitViewOptions={{ padding: 0.16 }}
                minZoom={0.25}
                maxZoom={2}
                nodesDraggable={false}
                nodesConnectable={false}
                proOptions={{ hideAttribution: true }}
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
