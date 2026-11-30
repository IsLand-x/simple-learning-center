import type { BookItem, ReaderPreferences } from "@learning-center/shared";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { resolveReaderStyle } from "@/lib/reader-themes";
import { READER_FONT_STACKS } from "@/lib/readerFonts";
import { useUiStore } from "@/stores/ui-store";
import type {
  ReaderLocationUpdate,
  ReaderSelectionEvent,
  ReaderSurfaceHandle,
} from "./EpubReaderSurface";
import { createTrackpadPageTurner, hasActiveSelection } from "./reader-gestures";

const DEMO_CHAPTERS = [
  {
    id: "demo-ch-1",
    href: "#demo-ch-1",
    title: "第一章：主动阅读与提问",
    paragraphs: [
      "真正的深度阅读并不是被动地把文字从纸面搬运到眼前，而是带着问题与作者展开持续对话。当你对一段论述产生疑惑、共鸣或反驳时，思考才真正开始。",
      "在学习中心中，你可以随时划选任意句子：将核心论点标记为高亮，用「评论」写下你的质疑与延伸案例，或直接发起「AI 提问」让助手结合当前章节与整本书的上下文为你拆解。",
      "优质的提问通常具有三个特征：锚定具体语境、聚焦核心概念之间的因果关系、并尝试将作者的框架迁移到你自己的现实问题中。",
    ],
  },
  {
    id: "demo-ch-2",
    href: "#demo-ch-2",
    title: "第二章：高亮、评论与概念卡片",
    paragraphs: [
      "许多读者在读完一本书后留下数百条高亮，却很少回顾。原因在于单纯的摘录缺少「加工」。给关键高亮补上一两句自己的评论，能把外部信息转化为内部记忆线索。",
      "遇到陌生术语或核心概念时，可以使用划词工具栏中的「查词」功能。AI 助手会结合当前书籍的语境生成清晰释义，并自动沉淀到右侧「术语」面板，方便随时查阅。",
      "所有高亮、评论与术语均绑定到稳定的书籍位置（EPUB CFI），无论切换设备、调整字号还是拖拽分栏宽度，都能精准定位且不会错位。",
    ],
  },
  {
    id: "demo-ch-3",
    href: "#demo-ch-3",
    title: "第三章：与 AI 协作构建知识网络",
    paragraphs: [
      "当你和 AI 助手围绕某一章节进行了多轮深入探讨后，可以直接在对话中说「把本次对话保存到讨论」，助手会自动读取完整会话并将高价值的问答沉淀为结构化的 Markdown 讨论卡片。",
      "你也可以打开「思维导图」面板，选择任意章节让模型提炼核心论点与逐字核验的原文出处，点击节点即可一键跳回书中原句。",
      "现在就可以点击右上角调整 21 套独立阅读纸张主题与排版密度，或回到书架导入你自己的 EPUB 电子书。",
    ],
  },
];

export const DemoBookSurface = forwardRef<
  ReaderSurfaceHandle,
  {
    book: BookItem;
    preferences: ReaderPreferences;
    onLocationChange: (loc: ReaderLocationUpdate) => void;
    onSelectText: (sel: ReaderSelectionEvent | null) => void;
  }
>(function DemoBookSurface({ book, preferences, onLocationChange, onSelectText }, ref) {
  const initialIndex = Math.max(
    0,
    Math.min(DEMO_CHAPTERS.length - 1, (book.currentPage ?? 1) - 1),
  );
  const [chapterIndex, setChapterIndex] = useState(initialIndex);
  const containerRef = useRef<HTMLDivElement>(null);

  const chapter = DEMO_CHAPTERS[chapterIndex]!;
  const style = resolveReaderStyle(preferences);

  useEffect(() => {
    let f2 = 0;
    const f1 = window.requestAnimationFrame(() => {
      f2 = window.requestAnimationFrame(() => {
        useUiStore.getState().markOpeningBookReady(book.id);
      });
    });
    return () => {
      window.cancelAnimationFrame(f1);
      window.cancelAnimationFrame(f2);
    };
  }, [book.id]);

  const goToIndex = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(DEMO_CHAPTERS.length - 1, nextIdx));
    setChapterIndex(clamped);
    const ch = DEMO_CHAPTERS[clamped]!;
    onSelectText(null);
    onLocationChange({
      progress: Math.round(((clamped + 1) / DEMO_CHAPTERS.length) * 100),
      currentCfi: ch.href,
      currentChapter: ch.title,
      currentPage: clamped + 1,
      totalPages: DEMO_CHAPTERS.length,
    });
  };

  useImperativeHandle(ref, () => ({
    prev: async () => goToIndex(chapterIndex - 1),
    next: async () => goToIndex(chapterIndex + 1),
    goTo: async (target) => {
      if (typeof target === "string") {
        const idx = DEMO_CHAPTERS.findIndex((c) => c.href === target || c.id === target);
        if (idx >= 0) goToIndex(idx);
      }
    },
    getCurrentVisibleText: () => `${chapter.title}\n\n${chapter.paragraphs.join("\n\n")}`,
    clearSelection: () => window.getSelection()?.removeAllRanges(),
  }));

  useEffect(() => {
    let debounceTimer: number | null = null;
    const emitSelection = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
      const anchor = sel.anchorNode;
      if (!anchor || !containerRef.current?.contains(anchor)) return;
      const text = sel.toString().trim();
      if (!text) return;
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      onSelectText({
        text,
        cfi: `${chapter.href}:${text.slice(0, 24)}`,
        chapter: chapter.title,
        page: chapterIndex + 1,
        rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      });
    };
    const handleSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return;
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(emitSelection, 140);
    };
    document.addEventListener("mouseup", emitSelection);
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      document.removeEventListener("mouseup", emitSelection);
      document.removeEventListener("selectionchange", handleSelectionChange);
    };
  }, [chapter, chapterIndex, onSelectText]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const trackpad = createTrackpadPageTurner({
      horizontalOnly: true,
      onTurnPage: (dir) => goToIndex(chapterIndex + (dir === "next" ? 1 : -1)),
    });
    let touchStartX = 0;
    let touchStartY = 0;
    const handleTouchStart = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      if (!t) return;
      touchStartX = t.screenX;
      touchStartY = t.screenY;
    };
    const handleTouchEnd = (e: TouchEvent) => {
      if (hasActiveSelection(window.getSelection())) return;
      const t = e.changedTouches[0];
      if (!t) return;
      const dx = t.screenX - touchStartX;
      const dy = t.screenY - touchStartY;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        goToIndex(chapterIndex + (dx < 0 ? 1 : -1));
      }
    };
    el.addEventListener("wheel", trackpad.handleWheel, { passive: false });
    el.addEventListener("touchstart", handleTouchStart, { passive: true });
    el.addEventListener("touchend", handleTouchEnd, { passive: true });
    return () => {
      trackpad.dispose();
      el.removeEventListener("wheel", trackpad.handleWheel);
      el.removeEventListener("touchstart", handleTouchStart);
      el.removeEventListener("touchend", handleTouchEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapterIndex]);

  return (
    <div
      ref={containerRef}
      className="h-full overflow-y-auto overscroll-x-none px-6 pt-8 pb-[calc(4rem+env(safe-area-inset-bottom,0px))] md:px-14 md:py-10"
      style={{
        backgroundColor: style.paperColor,
        color: style.textColor,
        fontFamily: READER_FONT_STACKS[style.fontFamily],
        fontSize: `${style.fontSize}px`,
        lineHeight: style.density.lineHeight,
      }}
    >
      <article className="mx-auto max-w-[720px]">
        <h1 className="mb-6 text-[1.45em] font-semibold leading-snug">{chapter.title}</h1>
        <div className="space-y-5">
          {chapter.paragraphs.map((p, idx) => (
            <p
              key={idx}
              style={{
                textIndent: preferences.paragraphStyle === "spaced" ? "0" : "2em",
                marginBottom: `${style.paragraphSpacing}em`,
              }}
            >
              {p}
            </p>
          ))}
        </div>
      </article>
    </div>
  );
});
