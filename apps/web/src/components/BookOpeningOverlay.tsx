import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BookCover } from "@/components/BookCover";
import {
  useUiStore,
  type BookClosingTransition,
  type BookOpeningTransition,
} from "@/stores/ui-store";

interface TurningLeaf {
  id: number;
  pageIndex: number;
  mode: "flow" | "final";
}

// Mobile full-bleed timing constants
const MOBILE_COVER_STAGE_MS = 720;
const MOBILE_COVER_SWING_MS = 860;
const MOBILE_FIRST_LEAF_AT_MS = 480;
const MOBILE_FAST_READY_FINAL_AT_MS = 620;
const MOBILE_FLOW_SPAWN_MS = 380;
const MOBILE_FLOW_LEAF_MS = 820;
const MOBILE_FINAL_LEAF_MS = 1280;

// Desktop centered 2:3 hardcover spread timing constants
const DESK_STAGE_MOVE_MS = 640;
const DESK_FIRST_LEAF_AT_MS = 520;
const DESK_FAST_READY_FINAL_AT_MS = 680;
const DESK_FLOW_SPAWN_MS = 360;
const DESK_FLOW_LEAF_MS = 740;
const DESK_FINAL_LEAF_MS = 1020;
const DESK_REVEAL_FADE_MS = 380;

const FALLBACK_READY_MS = 14_000;

function isDesktopSpreadViewport(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.innerWidth >= 840 &&
    window.innerWidth / Math.max(1, window.innerHeight) >= 1.15
  );
}

function getDesktopSpreadMetrics(vw: number, vh: number) {
  const bookH = Math.round(Math.min(vh * 0.72, 620));
  const pageW = Math.round(bookH * 0.68); // Authentic 2:3 hardcover proportion
  const spineX = Math.round(vw / 2);
  const bookTop = Math.round((vh - bookH) / 2);
  return { bookH, pageW, spineX, bookTop };
}

type LineSpec = {
  segments: number[];
  indent?: boolean;
};

type PageBlock =
  | { kind: "heading"; widths: number[]; chapterLabel?: string }
  | { kind: "paragraph"; lines: LineSpec[] }
  | { kind: "quote"; lines: LineSpec[] }
  | { kind: "divider" };

/**
 * Four literary book-page layouts rendered with delicate fine-stroke ink lines
 * and authentic serif running heads/folios so every turning page feels like
 * softly unfocused print rather than boxy skeleton bars.
 */
const PAGE_VARIANTS: PageBlock[][] = [
  // Variant 0: Chapter opening
  [
    { kind: "heading", chapterLabel: "第 一 章", widths: [34, 19] },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [21, 14, 24, 12, 11] },
        { segments: [17, 26, 13, 21, 15] },
        { segments: [28, 12, 19, 16, 17] },
        { segments: [15, 22, 18, 25, 11] },
        { segments: [23, 16, 19] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [19, 23, 14, 18, 9] },
        { segments: [25, 15, 22, 14, 17] },
        { segments: [14, 24, 17, 21, 16] },
        { segments: [22, 16, 26, 13, 14] },
        { segments: [19, 21, 15, 23, 13] },
        { segments: [16, 14, 11] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [24, 15, 19, 16, 10] },
        { segments: [18, 22, 16, 24, 13] },
        { segments: [21, 25, 14, 18, 12] },
        { segments: [20, 14, 17] },
      ],
    },
  ],
  // Variant 1: Classic flowing literary prose
  [
    {
      kind: "paragraph",
      lines: [
        { segments: [24, 16, 22, 15, 16] },
        { segments: [18, 27, 14, 19, 15] },
        { segments: [25, 13, 20, 17, 17] },
        { segments: [16, 23, 19, 21, 13] },
        { segments: [21, 18, 12] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [20, 18, 21, 13, 11] },
        { segments: [26, 14, 19, 17, 17] },
        { segments: [17, 24, 16, 22, 14] },
        { segments: [22, 19, 23, 14, 15] },
        { segments: [15, 25, 18, 19, 15] },
        { segments: [20, 15, 23, 16, 16] },
        { segments: [18, 21] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [22, 19, 15, 17, 10] },
        { segments: [16, 24, 20, 18, 15] },
        { segments: [27, 15, 18, 17, 15] },
        { segments: [20, 22, 15, 18, 14] },
        { segments: [16, 19, 13] },
      ],
    },
  ],
  // Variant 2: Prose with refined epigraph / quotation
  [
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [21, 19, 17, 15, 11] },
        { segments: [25, 16, 22, 15, 15] },
        { segments: [18, 22, 19, 20, 14] },
        { segments: [23, 15, 14] },
      ],
    },
    {
      kind: "quote",
      lines: [
        { segments: [26, 18, 21, 14] },
        { segments: [19, 24, 17, 16] },
        { segments: [22, 17, 14] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [19, 22, 16, 15, 11] },
        { segments: [25, 17, 20, 16, 15] },
        { segments: [16, 23, 21, 18, 15] },
        { segments: [22, 17, 19, 20, 14] },
        { segments: [19, 22, 16, 17, 14] },
        { segments: [17, 14] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [23, 16, 19, 14, 11] },
        { segments: [20, 21, 17, 19, 15] },
        { segments: [18, 15, 20] },
      ],
    },
  ],
  // Variant 3: Section break with centered fleuron
  [
    {
      kind: "paragraph",
      lines: [
        { segments: [22, 20, 16, 19, 16] },
        { segments: [17, 25, 19, 16, 16] },
        { segments: [24, 14, 21, 17, 16] },
        { segments: [19, 18, 14] },
      ],
    },
    { kind: "divider" },
    { kind: "heading", chapterLabel: "§  II", widths: [25] },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [22, 17, 19, 14, 11] },
        { segments: [26, 15, 22, 15, 15] },
        { segments: [16, 23, 20, 19, 15] },
        { segments: [21, 19, 17, 20, 15] },
        { segments: [24, 18, 19, 15, 14] },
        { segments: [18, 21, 12] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [19, 22, 16, 15, 11] },
        { segments: [23, 17, 21, 16, 14] },
        { segments: [18, 15, 17] },
      ],
    },
  ],
];

const CHAPTER_CN = ["序", "一", "二", "三", "四", "五", "六", "七", "八"];

function MicroInkLine({
  line,
  textColor,
  opacity,
  compact = false,
}: {
  line: LineSpec;
  textColor: string;
  opacity: number;
  compact?: boolean;
}) {
  return (
    <div
      className={compact ? "flex items-center gap-[5px]" : "flex items-center gap-[5px] sm:gap-[7px]"}
      style={{ paddingLeft: line.indent ? "1.8em" : undefined }}
    >
      {line.segments.map((w, i) => (
        <span
          key={i}
          className={compact ? "block h-[2.5px] rounded-full" : "block h-[2.5px] rounded-full sm:h-[3px]"}
          style={{
            width: `${w}%`,
            backgroundColor: textColor,
            opacity,
          }}
        />
      ))}
    </div>
  );
}

function SimulatedBookPage({
  pageIndex,
  title,
  author,
  paperColor,
  textColor,
  isDark,
  side = "single",
  showForeEdge = false,
}: {
  pageIndex: number;
  title: string;
  author: string;
  paperColor: string;
  textColor: string;
  isDark: boolean;
  side?: "single" | "left" | "right";
  showForeEdge?: boolean;
}) {
  const blocks = PAGE_VARIANTS[Math.abs(pageIndex) % PAGE_VARIANTS.length]!;
  const compact = side !== "single";
  const inkOpacity = isDark ? 0.16 : 0.145;
  const headingOpacity = isDark ? 0.25 : 0.23;
  const runningHeader = pageIndex % 2 === 0 ? title : author || title;
  const pageNumber = 12 + pageIndex;
  const chapterBadge =
    pageIndex === 0
      ? "卷首"
      : `第${CHAPTER_CN[(pageIndex % (CHAPTER_CN.length - 1)) + 1]}节`;

  return (
    <div
      className="relative flex size-full flex-col overflow-hidden select-none"
      style={{
        backgroundColor: paperColor,
        color: textColor,
      }}
    >
      {/* Center-spine gutter curve shadow */}
      {side === "left" ? (
        <div
          className="pointer-events-none absolute inset-y-0 right-0 w-10"
          style={{
            background: isDark
              ? "linear-gradient(to left, rgba(0,0,0,0.42), rgba(0,0,0,0.12) 45%, transparent)"
              : "linear-gradient(to left, rgba(38,28,16,0.13), rgba(38,28,16,0.035) 45%, transparent)",
          }}
        />
      ) : (
        <div
          className="pointer-events-none absolute inset-y-0 left-0 w-10"
          style={{
            background: isDark
              ? "linear-gradient(to right, rgba(0,0,0,0.38), rgba(0,0,0,0.1) 45%, transparent)"
              : "linear-gradient(to right, rgba(38,28,16,0.11), rgba(38,28,16,0.03) 45%, transparent)",
          }}
        />
      )}

      <div
        className={
          compact
            ? "flex size-full flex-col px-8 py-8"
            : "mx-auto flex size-full max-w-[660px] flex-col px-7 pt-[calc(2.35rem+env(safe-area-inset-top,0px))] pb-[calc(2.1rem+env(safe-area-inset-bottom,0px))] sm:px-14 sm:py-12"
        }
      >
        {/* Fine editorial running head */}
        <div
          className={
            compact
              ? "mb-5 flex items-center justify-between pb-2"
              : "mb-8 flex items-center justify-between pb-2.5 sm:mb-10"
          }
          style={{
            borderBottom: `1px solid ${isDark ? "rgba(255,255,255,0.065)" : "rgba(0,0,0,0.065)"}`,
            opacity: 0.36,
          }}
        >
          <span className="font-editorial-serif max-w-[72%] truncate text-[10.5px] tracking-[0.08em]">
            {runningHeader}
          </span>
          <span className="font-editorial-serif text-[10px] tracking-[0.14em] opacity-80">
            {chapterBadge}
          </span>
        </div>

        {/* Fine printed micro-typography body */}
        <div className={compact ? "flex-1 space-y-4 overflow-hidden" : "flex-1 space-y-6 overflow-hidden sm:space-y-7"}>
          {blocks.map((block, bIdx) => {
            if (block.kind === "heading") {
              return (
                <div key={bIdx} className={compact ? "space-y-2 pt-0.5 pb-1.5" : "space-y-3 pt-1 pb-2.5"}>
                  {block.chapterLabel && (
                    <div
                      className="font-editorial-serif text-[10.5px] tracking-[0.26em]"
                      style={{ opacity: 0.34 }}
                    >
                      {block.chapterLabel}
                    </div>
                  )}
                  <div className="space-y-2">
                    {block.widths.map((w, i) => (
                      <div
                        key={i}
                        className={compact ? "h-[4px] rounded-full" : "h-[4.5px] rounded-full sm:h-[5px]"}
                        style={{
                          width: `${w}%`,
                          backgroundColor: textColor,
                          opacity: headingOpacity,
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            }

            if (block.kind === "divider") {
              return (
                <div
                  key={bIdx}
                  className="font-editorial-serif py-0.5 text-center text-[10.5px] tracking-[0.55em]"
                  style={{ opacity: 0.34 }}
                >
                  · · ·
                </div>
              );
            }

            if (block.kind === "quote") {
              return (
                <div
                  key={bIdx}
                  className={
                    compact
                      ? "ml-1.5 space-y-[11px] py-0.5 pl-3"
                      : "ml-2 space-y-[15px] py-1 pl-4 sm:ml-4 sm:space-y-[17px]"
                  }
                  style={{
                    borderLeft: `1.5px solid ${
                      isDark ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.15)"
                    }`,
                  }}
                >
                  {block.lines.map((line, lIdx) => (
                    <MicroInkLine
                      key={lIdx}
                      line={line}
                      textColor={textColor}
                      opacity={inkOpacity * 0.92}
                      compact={compact}
                    />
                  ))}
                </div>
              );
            }

            return (
              <div
                key={bIdx}
                className={compact ? "space-y-[11px]" : "space-y-[15px] sm:space-y-[17px]"}
              >
                {block.lines.map((line, lIdx) => (
                  <MicroInkLine
                    key={lIdx}
                    line={line}
                    textColor={textColor}
                    opacity={inkOpacity}
                    compact={compact}
                  />
                ))}
              </div>
            );
          })}
        </div>

        {/* Bottom centered folio */}
        <div
          className="mt-4 text-center font-editorial-serif text-[10.5px] tabular-nums tracking-[0.18em]"
          style={{ opacity: 0.32 }}
        >
          — {pageNumber} —
        </div>
      </div>

      {/* Subtle layered fore-edge lines on the outer edge of the book block */}
      {showForeEdge && side !== "left" && (
        <div
          className="pointer-events-none absolute inset-y-0 right-0 w-[6px]"
          style={{
            background: isDark
              ? "repeating-linear-gradient(to left, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, rgba(0,0,0,0.24) 1px, rgba(0,0,0,0.24) 2px)"
              : "repeating-linear-gradient(to left, rgba(45,35,20,0.095) 0px, rgba(45,35,20,0.095) 1px, rgba(255,255,255,0.28) 1px, rgba(255,255,255,0.28) 2px)",
          }}
        />
      )}
      {showForeEdge && side === "left" && (
        <div
          className="pointer-events-none absolute inset-y-0 left-0 w-[6px]"
          style={{
            background: isDark
              ? "repeating-linear-gradient(to right, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, rgba(0,0,0,0.24) 1px, rgba(0,0,0,0.24) 2px)"
              : "repeating-linear-gradient(to right, rgba(45,35,20,0.095) 0px, rgba(45,35,20,0.095) 1px, rgba(255,255,255,0.28) 1px, rgba(255,255,255,0.28) 2px)",
          }}
        />
      )}
    </div>
  );
}

/**
 * Refined hardcover inside endpaper shown on the left half when the cover opens 180deg on Desktop.
 */
function HardcoverEndpaper({
  title,
  author,
  paperColor,
  textColor,
  isDark,
}: {
  title: string;
  author: string;
  paperColor: string;
  textColor: string;
  isDark: boolean;
}) {
  return (
    <div
      className="relative flex size-full flex-col items-center justify-center overflow-hidden px-10 text-center select-none"
      style={{
        backgroundColor: paperColor,
        color: textColor,
      }}
    >
      {/* Subtle tinted endpaper wash */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundColor: isDark ? "rgba(0,0,0,0.16)" : "rgba(45,35,20,0.03)",
        }}
      />
      {/* Spine gutter shadow on right edge */}
      <div
        className="pointer-events-none absolute inset-y-0 right-0 w-12"
        style={{
          background: isDark
            ? "linear-gradient(to left, rgba(0,0,0,0.46), transparent)"
            : "linear-gradient(to left, rgba(38,28,16,0.14), transparent)",
        }}
      />
      <div className="relative z-[1] max-w-[82%] space-y-2.5" style={{ opacity: 0.42 }}>
        <div className="mx-auto h-px w-8 bg-current opacity-50" />
        <p className="font-editorial-serif line-clamp-2 text-[15px] font-medium tracking-[0.08em]">
          {title}
        </p>
        {author && (
          <p className="font-editorial-serif truncate text-[11px] tracking-[0.12em] opacity-80">
            {author}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Desktop wide-screen centered 2:3 hardcover spread opening animation:
 * 1. Lifts the book off the shelf with exact 2:3 uniform scaling (zero stretch!)
 *    to desk center while swinging the front hardcover 180deg open onto the left.
 * 2. Turns overlapping 180deg paper leaves smoothly from right page to left page
 *    while the EPUB downloads & parses.
 * 3. Slows for the final 180deg page turn, then softly dissolves the desk spread
 *    directly into the matching paper-colored reader canvas underneath.
 */
function DesktopBookOpeningOverlay({ openingBook }: { openingBook: BookOpeningTransition }) {
  const setOpeningBook = useUiStore((s) => s.setOpeningBook);

  const [expanded, setExpanded] = useState(false);
  const [staticLeftPage, setStaticLeftPage] = useState<number | null>(null);
  const [staticRightPage, setStaticRightPage] = useState(0);
  const [leaves, setLeaves] = useState<TurningLeaf[]>([]);
  const [fadingOut, setFadingOut] = useState(false);

  const readyRef = useRef(false);
  readyRef.current = Boolean(openingBook.ready);

  const startedAt = openingBook.startedAt;

  useEffect(() => {
    let cancelled = false;
    let frame1 = 0;
    let frame2 = 0;
    const timers: number[] = [];

    const addTimer = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        if (!cancelled) fn();
      }, ms);
      timers.push(id);
      return id;
    };

    setExpanded(false);
    setStaticLeftPage(null);
    setStaticRightPage(0);
    setLeaves([]);
    setFadingOut(false);

    const launchFinalLeaf = (pageIndex: number) => {
      setStaticRightPage(pageIndex + 1);
      setLeaves((prev) => [...prev, { id: pageIndex, pageIndex, mode: "final" }]);

      addTimer(() => {
        setFadingOut(true);
      }, DESK_FINAL_LEAF_MS - 180);

      addTimer(() => {
        setOpeningBook(null);
      }, DESK_FINAL_LEAF_MS - 180 + DESK_REVEAL_FADE_MS + 40);
    };

    const launchFlowStep = (pageIndex: number) => {
      if (readyRef.current) {
        launchFinalLeaf(pageIndex);
        return;
      }

      setStaticRightPage(pageIndex + 1);
      setLeaves((prev) => [...prev, { id: pageIndex, pageIndex, mode: "flow" }]);

      addTimer(() => {
        setStaticLeftPage(pageIndex);
        setLeaves((prev) => prev.filter((item) => item.id !== pageIndex));
      }, DESK_FLOW_LEAF_MS + 40);

      const jitter = pageIndex % 2 === 0 ? 16 : -14;
      addTimer(() => {
        launchFlowStep(pageIndex + 1);
      }, DESK_FLOW_SPAWN_MS + jitter);
    };

    frame1 = window.requestAnimationFrame(() => {
      frame2 = window.requestAnimationFrame(() => {
        if (!cancelled) setExpanded(true);
      });
    });

    addTimer(() => {
      if (readyRef.current) {
        addTimer(() => {
          launchFinalLeaf(0);
        }, Math.max(0, DESK_FAST_READY_FINAL_AT_MS - DESK_FIRST_LEAF_AT_MS));
      } else {
        launchFlowStep(0);
      }
    }, DESK_FIRST_LEAF_AT_MS);

    addTimer(() => {
      readyRef.current = true;
    }, FALLBACK_READY_MS);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame1);
      window.cancelAnimationFrame(frame2);
      for (const id of timers) window.clearTimeout(id);
    };
  }, [startedAt, setOpeningBook]);

  const { rect, paperColor, textColor, isDark, title, author, coverSrc } = openingBook;
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const { bookH, pageW, spineX, bookTop } = getDesktopSpreadMetrics(vw, vh);

  const sx = Math.max(0.08, rect.width / pageW);
  const sy = Math.max(0.08, rect.height / bookH);
  const initialTx = rect.left - spineX + pageW - rect.width;
  const initialTy = rect.top - bookTop;

  const spreadTransform = !expanded
    ? `translate3d(${initialTx}px, ${initialTy}px, 0px) scale3d(${sx}, ${sy}, 1)`
    : fadingOut
      ? "translate3d(0px, 0px, 0px) scale3d(1.045, 1.045, 1)"
      : "translate3d(0px, 0px, 0px) scale3d(1, 1, 1)";

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[70]"
      style={{
        opacity: fadingOut ? 0 : 1,
        transition: `opacity ${DESK_REVEAL_FADE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
        willChange: "opacity",
      }}
    >
      {/* Calm matching paper-tinted reading desk backdrop */}
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: paperColor,
          opacity: expanded ? 0.98 : 0,
          transition: "opacity 500ms cubic-bezier(0.22, 1, 0.36, 1)",
          willChange: "opacity",
        }}
      />

      {/* Centered 2-page spread stage (2:3 proportion per page; right half maps 1:1 to clicked shelf cover) */}
      <div
        style={{
          position: "fixed",
          left: spineX - pageW,
          top: bookTop,
          width: pageW * 2,
          height: bookH,
          transformOrigin: "0 0",
          transform: spreadTransform,
          transition: fadingOut
            ? `transform ${DESK_REVEAL_FADE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
            : `transform ${DESK_STAGE_MOVE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
          willChange: "transform",
          perspective: "2200px",
          perspectiveOrigin: "50% 50%",
        }}
      >
        {/* Subtle desk shadow beneath the open spread (grows as cover opens) */}
        <div
          className="pointer-events-none absolute inset-y-2 rounded-[6px]"
          style={{
            left: expanded ? 6 : pageW + 4,
            right: 6,
            boxShadow: isDark
              ? "0 26px 64px rgba(0,0,0,0.62), 0 8px 20px rgba(0,0,0,0.4)"
              : "0 24px 60px rgba(34,25,14,0.16), 0 6px 18px rgba(34,25,14,0.08)",
            transition: "left 560ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        />

        {/* Static Left Page (appears once the first leaf lands on the left half) */}
        {staticLeftPage !== null && (
          <div
            className="absolute top-0 bottom-0 left-0 w-1/2 overflow-hidden rounded-l-[5px]"
            style={{
              zIndex: 25,
              borderTop: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
              borderBottom: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
              borderLeft: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
            }}
          >
            <SimulatedBookPage
              pageIndex={staticLeftPage + 1}
              title={title}
              author={author}
              paperColor={paperColor}
              textColor={textColor}
              isDark={isDark}
              side="left"
              showForeEdge
            />
          </div>
        )}

        {/* Static Right Page (underneath lifting leaves) */}
        <div
          className="absolute top-0 right-0 bottom-0 w-1/2 overflow-hidden rounded-r-[5px]"
          style={{
            zIndex: 25,
            borderTop: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
            borderBottom: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
            borderRight: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
          }}
        >
          <SimulatedBookPage
            pageIndex={staticRightPage}
            title={title}
            author={author}
            paperColor={paperColor}
            textColor={textColor}
            isDark={isDark}
            side="right"
            showForeEdge
          />
        </div>

        {/* Overlapping 180deg turning inner paper leaves */}
        {leaves.map((leaf) => {
          const isFinal = leaf.mode === "final";
          const leafStyle = {
            position: "absolute",
            top: 0,
            bottom: 0,
            left: "50%",
            width: "50%",
            transformOrigin: "left center",
            transformStyle: "preserve-3d",
            WebkitTransformStyle: "preserve-3d",
            willChange: "transform",
            "--leaf-z-right": String(Math.max(40, 520 - leaf.id)),
            "--leaf-z-left": String(460 + leaf.id),
          } as CSSProperties;

          return (
            <div
              key={`${leaf.mode}-${leaf.id}`}
              className={isFinal ? "animate-desk-leaf-final" : "animate-desk-leaf-flow"}
              style={leafStyle}
            >
              {/* Front (right-facing) side of leaf */}
              <div
                className="absolute inset-0 overflow-hidden rounded-r-[5px]"
                style={{
                  backfaceVisibility: "hidden",
                  WebkitBackfaceVisibility: "hidden",
                  borderTop: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
                  borderBottom: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
                  borderRight: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
                }}
              >
                <SimulatedBookPage
                  pageIndex={leaf.pageIndex}
                  title={title}
                  author={author}
                  paperColor={paperColor}
                  textColor={textColor}
                  isDark={isDark}
                  side="right"
                />
                <div className="pointer-events-none absolute inset-0 overflow-hidden">
                  <div
                    className={`absolute inset-y-0 -left-1/3 w-[166%] ${
                      isFinal ? "animate-book-sheen-final" : "animate-book-sheen-flow"
                    }`}
                    style={{
                      background: isDark
                        ? "linear-gradient(95deg, transparent 22%, rgba(255,255,255,0.06) 46%, rgba(0,0,0,0.22) 60%, transparent 80%)"
                        : "linear-gradient(95deg, transparent 22%, rgba(255,255,255,0.42) 45%, rgba(45,34,20,0.09) 60%, transparent 80%)",
                    }}
                  />
                </div>
              </div>

              {/* Back (left-facing) side of leaf once rotated past -90deg */}
              <div
                className="absolute inset-0 overflow-hidden rounded-l-[5px]"
                style={{
                  transform: "rotateY(180deg)",
                  backfaceVisibility: "hidden",
                  WebkitBackfaceVisibility: "hidden",
                  borderTop: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
                  borderBottom: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
                  borderLeft: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
                }}
              >
                <SimulatedBookPage
                  pageIndex={leaf.pageIndex + 1}
                  title={title}
                  author={author}
                  paperColor={paperColor}
                  textColor={textColor}
                  isDark={isDark}
                  side="left"
                />
              </div>
            </div>
          );
        })}

        {/* Front Hardcover: swings full 180deg onto left half to reveal elegant endpaper */}
        <div
          className={expanded ? "animate-desk-cover-open" : undefined}
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: "50%",
            width: "50%",
            zIndex: 540,
            transformOrigin: "left center",
            transformStyle: "preserve-3d",
            WebkitTransformStyle: "preserve-3d",
            willChange: "transform",
          }}
        >
          {/* Outer 2:3 Hardcover Face */}
          <div
            className="absolute inset-0 overflow-hidden rounded-r-[6px] rounded-l-[2px]"
            style={{
              backfaceVisibility: "hidden",
              WebkitBackfaceVisibility: "hidden",
            }}
          >
            <BookCover
              seed={openingBook.bookId}
              title={title}
              author={author}
              coverSrc={coverSrc}
              className="size-full aspect-auto rounded-none shadow-none"
            />
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "linear-gradient(102deg, rgba(255,255,255,0.14) 0%, rgba(0,0,0,0) 44%, rgba(0,0,0,0.22) 100%)",
                opacity: expanded ? 1 : 0,
                transition: "opacity 520ms ease-out",
              }}
            />
          </div>

          {/* Inner Endpaper Back Face (visible when opened flat onto the left) */}
          <div
            className="absolute inset-0 overflow-hidden rounded-l-[6px] rounded-r-[2px]"
            style={{
              transform: "rotateY(180deg)",
              backfaceVisibility: "hidden",
              WebkitBackfaceVisibility: "hidden",
              borderTop: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.1)"}`,
              borderBottom: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.1)"}`,
              borderLeft: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.1)"}`,
            }}
          >
            <HardcoverEndpaper
              title={title}
              author={author}
              paperColor={paperColor}
              textColor={textColor}
              isDark={isDark}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Mobile portrait full-bleed 3D book-opening & overlapping page-turn transition.
 */
function MobileBookOpeningOverlay({ openingBook }: { openingBook: BookOpeningTransition }) {
  const setOpeningBook = useUiStore((s) => s.setOpeningBook);

  const [expanded, setExpanded] = useState(false);
  const [coverHidden, setCoverHidden] = useState(false);
  const [staticUnderPage, setStaticUnderPage] = useState(0);
  const [revealingReal, setRevealingReal] = useState(false);
  const [leaves, setLeaves] = useState<TurningLeaf[]>([]);

  const readyRef = useRef(false);
  readyRef.current = Boolean(openingBook.ready);
  const startedAt = openingBook.startedAt;

  useEffect(() => {
    let cancelled = false;
    let frame1 = 0;
    let frame2 = 0;
    const timers: number[] = [];

    const addTimer = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        if (!cancelled) fn();
      }, ms);
      timers.push(id);
      return id;
    };

    setExpanded(false);
    setCoverHidden(false);
    setStaticUnderPage(0);
    setRevealingReal(false);
    setLeaves([]);

    const launchFinalLeaf = (pageIndex: number) => {
      setRevealingReal(true);
      setLeaves((prev) => [...prev, { id: pageIndex, pageIndex, mode: "final" }]);
      addTimer(() => {
        setOpeningBook(null);
      }, MOBILE_FINAL_LEAF_MS + 60);
    };

    const launchFlowStep = (pageIndex: number) => {
      if (readyRef.current) {
        launchFinalLeaf(pageIndex);
        return;
      }

      setStaticUnderPage(pageIndex + 1);
      setLeaves((prev) => [...prev, { id: pageIndex, pageIndex, mode: "flow" }]);

      addTimer(() => {
        setLeaves((prev) => prev.filter((item) => item.id !== pageIndex));
      }, MOBILE_FLOW_LEAF_MS + 60);

      const cadenceJitter = pageIndex % 2 === 0 ? 18 : -16;
      addTimer(() => {
        launchFlowStep(pageIndex + 1);
      }, MOBILE_FLOW_SPAWN_MS + cadenceJitter);
    };

    frame1 = window.requestAnimationFrame(() => {
      frame2 = window.requestAnimationFrame(() => {
        if (!cancelled) setExpanded(true);
      });
    });

    addTimer(() => {
      setCoverHidden(true);
    }, MOBILE_COVER_SWING_MS + 80);

    addTimer(() => {
      if (readyRef.current) {
        addTimer(() => {
          launchFinalLeaf(0);
        }, Math.max(0, MOBILE_FAST_READY_FINAL_AT_MS - MOBILE_FIRST_LEAF_AT_MS));
      } else {
        launchFlowStep(0);
      }
    }, MOBILE_FIRST_LEAF_AT_MS);

    addTimer(() => {
      readyRef.current = true;
    }, FALLBACK_READY_MS);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame1);
      window.cancelAnimationFrame(frame2);
      for (const id of timers) window.clearTimeout(id);
    };
  }, [startedAt, setOpeningBook]);

  const { rect, paperColor, textColor, isDark, title, author, coverSrc } = openingBook;

  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const scaleX = Math.max(0.05, rect.width / vw);
  const scaleY = Math.max(0.05, rect.height / vh);

  const stageTransform = expanded
    ? "translate3d(0px, 0px, 0px) scale3d(1, 1, 1)"
    : `translate3d(${rect.left}px, ${rect.top}px, 0px) scale3d(${scaleX}, ${scaleY}, 1)`;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[70]">
      {!revealingReal && (
        <div
          className="absolute inset-0"
          style={{
            backgroundColor: isDark ? "rgba(8, 8, 8, 0.56)" : "rgba(24, 20, 15, 0.22)",
            opacity: expanded ? 1 : 0,
            transition: "opacity 520ms cubic-bezier(0.22, 1, 0.36, 1)",
            willChange: "opacity",
          }}
        />
      )}

      <div
        style={{
          position: "fixed",
          inset: 0,
          transformOrigin: "0 0",
          transform: stageTransform,
          transition: `transform ${MOBILE_COVER_STAGE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
          willChange: "transform",
        }}
      >
        {!revealingReal && (
          <div
            className="absolute inset-0"
            style={{
              zIndex: 10,
              backgroundColor: paperColor,
              boxShadow: expanded
                ? "0 20px 60px rgba(0,0,0,0.16)"
                : "0 14px 36px rgba(0,0,0,0.26)",
            }}
          >
            <SimulatedBookPage
              pageIndex={staticUnderPage}
              title={title}
              author={author}
              paperColor={paperColor}
              textColor={textColor}
              isDark={isDark}
              showForeEdge
            />
          </div>
        )}

        {leaves.map((leaf) => {
          const isFinal = leaf.mode === "final";
          const leafZ = Math.max(20, 500 - leaf.id);
          return (
            <div
              key={`${leaf.mode}-${leaf.id}`}
              className="pointer-events-none absolute inset-0"
              style={{ zIndex: leafZ }}
            >
              <div
                className={`pointer-events-none absolute inset-y-0 left-0 w-[56%] ${
                  isFinal ? "animate-book-shadow-final" : "animate-book-shadow-flow"
                }`}
                style={{
                  background: isDark
                    ? "linear-gradient(to right, rgba(0,0,0,0.46) 0%, rgba(0,0,0,0.18) 46%, transparent 100%)"
                    : "linear-gradient(to right, rgba(36,26,14,0.15) 0%, rgba(36,26,14,0.055) 48%, transparent 100%)",
                  willChange: "transform, opacity",
                }}
              />

              <div
                className={isFinal ? "animate-book-leaf-final" : "animate-book-leaf-flow"}
                style={{
                  position: "absolute",
                  inset: 0,
                  transformOrigin: "left center",
                  backfaceVisibility: "hidden",
                  WebkitBackfaceVisibility: "hidden",
                  willChange: "transform, opacity",
                  boxShadow: isDark
                    ? "10px 0 34px rgba(0,0,0,0.48)"
                    : "10px 0 30px rgba(36,26,14,0.13)",
                }}
              >
                <SimulatedBookPage
                  pageIndex={leaf.pageIndex}
                  title={title}
                  author={author}
                  paperColor={paperColor}
                  textColor={textColor}
                  isDark={isDark}
                />

                <div className="pointer-events-none absolute inset-0 overflow-hidden">
                  <div
                    className={`absolute inset-y-0 -left-1/3 w-[166%] ${
                      isFinal ? "animate-book-sheen-final" : "animate-book-sheen-flow"
                    }`}
                    style={{
                      background: isDark
                        ? "linear-gradient(95deg, transparent 22%, rgba(255,255,255,0.065) 46%, rgba(0,0,0,0.22) 60%, transparent 80%)"
                        : "linear-gradient(95deg, transparent 22%, rgba(255,255,255,0.42) 45%, rgba(45,34,20,0.085) 60%, transparent 80%)",
                      willChange: "transform, opacity",
                    }}
                  />
                </div>

                <div
                  className={`pointer-events-none absolute inset-0 ${
                    isFinal ? "animate-book-shade-final" : "animate-book-shade-flow"
                  }`}
                  style={{
                    background: isDark
                      ? "linear-gradient(102deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.34) 100%)"
                      : "linear-gradient(102deg, rgba(42,32,18,0.02) 0%, rgba(42,32,18,0.14) 100%)",
                    willChange: "opacity",
                  }}
                />
              </div>
            </div>
          );
        })}

        {!coverHidden && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 600,
              transformOrigin: "left center",
              backfaceVisibility: "hidden",
              WebkitBackfaceVisibility: "hidden",
              transform: expanded
                ? "perspective(240vw) rotateY(-84deg)"
                : "perspective(240vw) rotateY(0deg)",
              opacity: expanded ? 0 : 1,
              transition: `transform ${MOBILE_COVER_SWING_MS}ms cubic-bezier(0.24, 0.82, 0.22, 1), opacity 220ms ease-out ${MOBILE_COVER_SWING_MS - 220}ms`,
              willChange: "transform, opacity",
              boxShadow: isDark
                ? "12px 0 38px rgba(0,0,0,0.52)"
                : "12px 0 34px rgba(32,24,14,0.22)",
            }}
          >
            <BookCover
              seed={openingBook.bookId}
              title={title}
              author={author}
              coverSrc={coverSrc}
              className="size-full aspect-auto rounded-none shadow-none"
            />
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "linear-gradient(102deg, rgba(255,255,255,0.16) 0%, rgba(0,0,0,0) 42%, rgba(0,0,0,0.28) 100%)",
                opacity: expanded ? 1 : 0,
                transition: "opacity 620ms ease-out",
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Adaptive BookOpeningOverlay:
 * - Desktop landscape (>=840px wide): centered 2:3 hardcover spread (zero cover stretching!)
 * - Mobile / portrait: full-bleed 3D hardcover & overlapping page turns
 */
export function BookOpeningOverlay() {
  const openingBook = useUiStore((s) => s.openingBook);
  const setOpeningBook = useUiStore((s) => s.setOpeningBook);
  const location = useLocation();
  const enteredReaderRef = useRef(false);

  const bookId = openingBook?.bookId ?? null;
  const startedAt = openingBook?.startedAt ?? null;

  useEffect(() => {
    if (!bookId) {
      enteredReaderRef.current = false;
      return;
    }
    const targetPath = `/books/${bookId}`;
    if (location.pathname === targetPath) {
      enteredReaderRef.current = true;
    } else if (enteredReaderRef.current) {
      setOpeningBook(null);
    }
  }, [bookId, location.pathname, setOpeningBook]);

  useEffect(() => {
    if (!startedAt) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setOpeningBook(null);
    }
  }, [startedAt, setOpeningBook]);

  if (!openingBook) return null;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;

  if (isDesktopSpreadViewport()) {
    return <DesktopBookOpeningOverlay key={openingBook.startedAt} openingBook={openingBook} />;
  }
  return <MobileBookOpeningOverlay key={openingBook.startedAt} openingBook={openingBook} />;
}

// ---------------------------------------------------------------------------
// Reverse Book-Closing & Return-to-Shelf Overlay (Desktop Spread + Mobile)
// ---------------------------------------------------------------------------

type ClosingPhase = "closing" | "docking";

const CLOSE_NAVIGATE_AT_MS = 570;
const CLOSE_DOCK_START_MS = 660;
const CLOSE_FAST_DOCK_START_MS = 450;
const CLOSE_DOCK_DURATION_MS = 580;

function extractBookIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/books\/([^/]+)$/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function findShelfCoverRect(bookId: string): {
  rect: { left: number; top: number; width: number; height: number };
  exact: boolean;
} {
  const escaped =
    typeof CSS !== "undefined" && typeof CSS.escape === "function"
      ? CSS.escape(bookId)
      : bookId.replace(/"/g, '\\"');
  const selectors = [
    `[data-shelf-book-id="${escaped}"] [data-book-cover]`,
    `[data-continue-book-id="${escaped}"] [data-book-cover]`,
  ];

  for (const sel of selectors) {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) continue;
    let r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.bottom < 0 || r.top > window.innerHeight) {
      el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
      r = el.getBoundingClientRect();
    }
    return {
      rect: { left: r.left, top: r.top, width: r.width, height: r.height },
      exact: true,
    };
  }

  const w = Math.min(168, window.innerWidth * 0.38);
  const h = w * 1.5;
  return {
    rect: {
      left: (window.innerWidth - w) / 2,
      top: Math.max(110, (window.innerHeight - h) * 0.36),
      width: w,
      height: h,
    },
    exact: false,
  };
}

/**
 * Desktop wide-screen reverse spread closing:
 * Softly brings up the centered 2:3 spread, folds a page + hardcover 180deg shut,
 * then glides the true-proportion 2:3 hardcover cleanly back into its shelf slot.
 */
function DesktopBookClosingOverlay({ closingBook }: { closingBook: BookClosingTransition }) {
  const setClosingBook = useUiStore((s) => s.setClosingBook);
  const navigate = useNavigate();

  const [mountedFade, setMountedFade] = useState(false);
  const [phase, setPhase] = useState<ClosingPhase>("closing");
  const [targetRect, setTargetRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [exactTarget, setExactTarget] = useState(true);

  const { bookId, alreadyOnShelf, startedAt, paperColor, textColor, isDark, title, author, coverSrc } =
    closingBook;

  useEffect(() => {
    let cancelled = false;
    let frame1 = 0;
    let frame2 = 0;
    const timers: number[] = [];

    const addTimer = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        if (!cancelled) fn();
      }, ms);
      timers.push(id);
      return id;
    };

    setMountedFade(false);
    setPhase("closing");
    setTargetRect(null);
    setExactTarget(true);

    frame1 = window.requestAnimationFrame(() => {
      if (!cancelled) setMountedFade(true);
    });

    if (!alreadyOnShelf) {
      addTimer(() => {
        navigate("/");
      }, CLOSE_NAVIGATE_AT_MS);
    }

    const beginDocking = (attempt: number) => {
      const found = findShelfCoverRect(bookId);
      if (!found.exact && attempt === 0) {
        addTimer(() => beginDocking(1), 90);
        return;
      }
      setTargetRect(found.rect);
      setExactTarget(found.exact);
      frame2 = window.requestAnimationFrame(() => {
        if (!cancelled) setPhase("docking");
      });
      addTimer(() => {
        setClosingBook(null);
      }, CLOSE_DOCK_DURATION_MS + 40);
    };

    addTimer(
      () => beginDocking(0),
      alreadyOnShelf ? CLOSE_FAST_DOCK_START_MS : CLOSE_DOCK_START_MS,
    );

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame1);
      window.cancelAnimationFrame(frame2);
      for (const id of timers) window.clearTimeout(id);
    };
  }, [startedAt, bookId, alreadyOnShelf, navigate, setClosingBook]);

  const isDocking = phase === "docking" && targetRect !== null;
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const { bookH, pageW, spineX, bookTop } = getDesktopSpreadMetrics(vw, vh);

  const dockTransform =
    isDocking && targetRect
      ? `translate3d(${targetRect.left - spineX + pageW - targetRect.width}px, ${targetRect.top - bookTop}px, 0px) scale3d(${Math.max(0.08, targetRect.width / pageW)}, ${Math.max(0.08, targetRect.height / bookH)}, 1)`
      : "translate3d(0px, 0px, 0px) scale3d(1, 1, 1)";

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[70]">
      {/* Calm paper-tinted desk veil that softly clears as closed book returns to bookshelf */}
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: paperColor,
          opacity: isDocking ? 0 : mountedFade ? 0.96 : 0,
          transition: isDocking
            ? `opacity ${Math.round(CLOSE_DOCK_DURATION_MS * 0.78)}ms cubic-bezier(0.22, 1, 0.36, 1)`
            : "opacity 160ms ease-out",
          willChange: "opacity",
        }}
      />

      {/* Centered 2-page spread stage shrinking uniformly back to shelf cover */}
      <div
        style={{
          position: "fixed",
          left: spineX - pageW,
          top: bookTop,
          width: pageW * 2,
          height: bookH,
          transformOrigin: "0 0",
          transform: dockTransform,
          opacity: isDocking && !exactTarget ? 0 : mountedFade ? 1 : 0,
          transition: isDocking
            ? `transform ${CLOSE_DOCK_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease-out ${CLOSE_DOCK_DURATION_MS - 240}ms`
            : "opacity 160ms ease-out",
          willChange: "transform, opacity",
          perspective: "2200px",
          perspectiveOrigin: "50% 50%",
        }}
      >
        {/* Subtle desk shadow (shrinks to right half once closed) */}
        <div
          className="pointer-events-none absolute inset-y-2 rounded-[6px]"
          style={{
            left: isDocking ? pageW + 2 : 6,
            right: 6,
            boxShadow: isDark
              ? "0 22px 52px rgba(0,0,0,0.56)"
              : "0 20px 48px rgba(34,25,14,0.16)",
            opacity: isDocking ? 0.45 : 1,
            transition: "opacity 420ms ease-out",
          }}
        />

        {/* Static Right Page (hidden once cover is shut & docking begins) */}
        {!isDocking && (
          <div
            className="absolute top-0 right-0 bottom-0 w-1/2 overflow-hidden rounded-r-[5px]"
            style={{
              zIndex: 25,
              borderTop: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
              borderBottom: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
              borderRight: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
            }}
          >
            <SimulatedBookPage
              pageIndex={1}
              title={title}
              author={author}
              paperColor={paperColor}
              textColor={textColor}
              isDark={isDark}
              side="right"
              showForeEdge
            />
          </div>
        )}

        {/* Inner page folding smoothly from left (-180deg) back onto right (0deg) */}
        {!isDocking && !alreadyOnShelf && (
          <div
            className="animate-desk-leaf-close"
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: "50%",
              width: "50%",
              transformOrigin: "left center",
              transformStyle: "preserve-3d",
              WebkitTransformStyle: "preserve-3d",
              willChange: "transform",
            }}
          >
            <div
              className="absolute inset-0 overflow-hidden rounded-r-[5px]"
              style={{
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
                borderTop: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
                borderBottom: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
                borderRight: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
              }}
            >
              <SimulatedBookPage
                pageIndex={0}
                title={title}
                author={author}
                paperColor={paperColor}
                textColor={textColor}
                isDark={isDark}
                side="right"
              />
            </div>
            <div
              className="absolute inset-0 overflow-hidden rounded-l-[5px]"
              style={{
                transform: "rotateY(180deg)",
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
                borderTop: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
                borderBottom: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
                borderLeft: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.09)"}`,
              }}
            >
              <SimulatedBookPage
                pageIndex={2}
                title={title}
                author={author}
                paperColor={paperColor}
                textColor={textColor}
                isDark={isDark}
                side="left"
              />
            </div>
          </div>
        )}

        {/* Front Hardcover folding from left (-180deg) shut onto right (0deg), then docking to shelf */}
        <div
          className={
            isDocking
              ? undefined
              : alreadyOnShelf
                ? "animate-desk-cover-close-fast"
                : "animate-desk-cover-close"
          }
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: "50%",
            width: "50%",
            zIndex: 540,
            transformOrigin: "left center",
            transformStyle: "preserve-3d",
            WebkitTransformStyle: "preserve-3d",
            willChange: "transform",
          }}
        >
          {/* Outer 2:3 Hardcover Face */}
          <div
            className="absolute inset-0 overflow-hidden rounded-r-[6px] rounded-l-[2px]"
            style={{
              backfaceVisibility: "hidden",
              WebkitBackfaceVisibility: "hidden",
            }}
          >
            <BookCover
              seed={bookId}
              title={title}
              author={author}
              coverSrc={coverSrc}
              className="size-full aspect-auto rounded-none shadow-none"
            />
          </div>

          {/* Inner Endpaper Back Face (visible while folding shut from the left) */}
          {!isDocking && (
            <div
              className="absolute inset-0 overflow-hidden rounded-l-[6px] rounded-r-[2px]"
              style={{
                transform: "rotateY(180deg)",
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
                borderTop: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.1)"}`,
                borderBottom: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.1)"}`,
                borderLeft: `1px solid ${isDark ? "rgba(255,255,255,0.08)" : "rgba(40,30,18,0.1)"}`,
              }}
            >
              <HardcoverEndpaper
                title={title}
                author={author}
                paperColor={paperColor}
                textColor={textColor}
                isDark={isDark}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Mobile portrait reverse closing & return-to-bookshelf transition.
 */
function MobileBookClosingOverlay({ closingBook }: { closingBook: BookClosingTransition }) {
  const setClosingBook = useUiStore((s) => s.setClosingBook);
  const navigate = useNavigate();

  const [phase, setPhase] = useState<ClosingPhase>("closing");
  const [targetRect, setTargetRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [exactTarget, setExactTarget] = useState(true);

  const { bookId, alreadyOnShelf, startedAt, paperColor, textColor, isDark, title, author, coverSrc } =
    closingBook;

  useEffect(() => {
    let cancelled = false;
    let frame1 = 0;
    const timers: number[] = [];

    const addTimer = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        if (!cancelled) fn();
      }, ms);
      timers.push(id);
      return id;
    };

    setPhase("closing");
    setTargetRect(null);
    setExactTarget(true);

    if (!alreadyOnShelf) {
      addTimer(() => {
        navigate("/");
      }, CLOSE_NAVIGATE_AT_MS);
    }

    const beginDocking = (attempt: number) => {
      const found = findShelfCoverRect(bookId);
      if (!found.exact && attempt === 0) {
        addTimer(() => beginDocking(1), 90);
        return;
      }
      setTargetRect(found.rect);
      setExactTarget(found.exact);
      frame1 = window.requestAnimationFrame(() => {
        if (!cancelled) setPhase("docking");
      });
      addTimer(() => {
        setClosingBook(null);
      }, CLOSE_DOCK_DURATION_MS + 40);
    };

    addTimer(
      () => beginDocking(0),
      alreadyOnShelf ? CLOSE_FAST_DOCK_START_MS : CLOSE_DOCK_START_MS,
    );

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame1);
      for (const id of timers) window.clearTimeout(id);
    };
  }, [startedAt, bookId, alreadyOnShelf, navigate, setClosingBook]);

  const isDocking = phase === "docking" && targetRect !== null;
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);

  const stageTransform =
    isDocking && targetRect
      ? `translate3d(${targetRect.left}px, ${targetRect.top}px, 0px) scale3d(${Math.max(0.05, targetRect.width / vw)}, ${Math.max(0.05, targetRect.height / vh)}, 1)`
      : "translate3d(0px, 0px, 0px) scale3d(1, 1, 1)";

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[70]">
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: isDark ? "rgba(8, 8, 8, 0.52)" : "rgba(24, 20, 15, 0.22)",
          opacity: isDocking ? 0 : 1,
          transition: `opacity ${Math.round(CLOSE_DOCK_DURATION_MS * 0.82)}ms cubic-bezier(0.22, 1, 0.36, 1)`,
          willChange: "opacity",
        }}
      />

      <div
        style={{
          position: "fixed",
          inset: 0,
          transformOrigin: "0 0",
          transform: stageTransform,
          opacity: isDocking && !exactTarget ? 0 : 1,
          transition: `transform ${CLOSE_DOCK_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease-out ${CLOSE_DOCK_DURATION_MS - 260}ms`,
          willChange: "transform, opacity",
        }}
      >
        {!isDocking && alreadyOnShelf && (
          <div className="absolute inset-0" style={{ zIndex: 10, backgroundColor: paperColor }}>
            <SimulatedBookPage
              pageIndex={1}
              title={title}
              author={author}
              paperColor={paperColor}
              textColor={textColor}
              isDark={isDark}
            />
          </div>
        )}

        {!isDocking && !alreadyOnShelf && (
          <>
            <div
              className="animate-book-close-shadow pointer-events-none absolute inset-y-0 left-0 w-[56%]"
              style={{
                zIndex: 20,
                background: isDark
                  ? "linear-gradient(to right, rgba(0,0,0,0.46) 0%, rgba(0,0,0,0.16) 46%, transparent 100%)"
                  : "linear-gradient(to right, rgba(36,26,14,0.15) 0%, rgba(36,26,14,0.05) 48%, transparent 100%)",
                willChange: "transform, opacity",
              }}
            />
            <div
              className="animate-book-leaf-close"
              style={{
                position: "absolute",
                inset: 0,
                zIndex: 30,
                transformOrigin: "left center",
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
                willChange: "transform, opacity",
                boxShadow: isDark
                  ? "10px 0 34px rgba(0,0,0,0.46)"
                  : "10px 0 28px rgba(36,26,14,0.13)",
              }}
            >
              <SimulatedBookPage
                pageIndex={0}
                title={title}
                author={author}
                paperColor={paperColor}
                textColor={textColor}
                isDark={isDark}
              />
            </div>
          </>
        )}

        <div
          className={
            isDocking
              ? undefined
              : alreadyOnShelf
                ? "animate-book-cover-close-fast"
                : "animate-book-cover-close"
          }
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 50,
            transformOrigin: "left center",
            backfaceVisibility: "hidden",
            WebkitBackfaceVisibility: "hidden",
            willChange: "transform, opacity",
            boxShadow: isDocking
              ? "0 12px 30px rgba(0,0,0,0.22)"
              : isDark
                ? "14px 0 40px rgba(0,0,0,0.55)"
                : "14px 0 36px rgba(32,24,14,0.24)",
          }}
        >
          <BookCover
            seed={bookId}
            title={title}
            author={author}
            coverSrc={coverSrc}
            className="size-full aspect-auto rounded-none shadow-none"
          />

          {!isDocking && (
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <div
                className="animate-book-close-sheen absolute inset-y-0 -left-1/3 w-[166%]"
                style={{
                  background: isDark
                    ? "linear-gradient(95deg, transparent 22%, rgba(255,255,255,0.1) 46%, rgba(0,0,0,0.25) 62%, transparent 82%)"
                    : "linear-gradient(95deg, transparent 22%, rgba(255,255,255,0.34) 46%, rgba(32,24,14,0.12) 62%, transparent 82%)",
                  willChange: "transform, opacity",
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Adaptive BookClosingOverlay:
 * Automatically detects browser/gesture back from /books/:id -> / and delegates
 * to either the Desktop 2:3 hardcover spread or Mobile portrait closing overlay.
 */
export function BookClosingOverlay() {
  const closingBook = useUiStore((s) => s.closingBook);
  const setClosingBook = useUiStore((s) => s.setClosingBook);
  const location = useLocation();
  const navigate = useNavigate();
  const prevPathRef = useRef(location.pathname);

  useEffect(() => {
    const prevPath = prevPathRef.current;
    prevPathRef.current = location.pathname;

    const prevBookId = extractBookIdFromPath(prevPath);
    if (!prevBookId || location.pathname !== "/") return;

    const state = useUiStore.getState();
    if (state.closingBook || state.openingBook) return;
    if (!state.activeBookSnapshot || state.activeBookSnapshot.bookId !== prevBookId) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    state.setClosingBook({
      ...state.activeBookSnapshot,
      startedAt: Date.now(),
      alreadyOnShelf: true,
    });
  }, [location.pathname]);

  useEffect(() => {
    if (!closingBook) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (!closingBook.alreadyOnShelf) navigate("/");
      setClosingBook(null);
    }
  }, [closingBook, navigate, setClosingBook]);

  if (!closingBook) return null;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;

  if (isDesktopSpreadViewport()) {
    return <DesktopBookClosingOverlay key={closingBook.startedAt} closingBook={closingBook} />;
  }
  return <MobileBookClosingOverlay key={closingBook.startedAt} closingBook={closingBook} />;
}
