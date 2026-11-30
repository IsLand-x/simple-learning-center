import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BookCover } from "@/components/BookCover";
import { useUiStore } from "@/stores/ui-store";

interface TurningLeaf {
  id: number;
  pageIndex: number;
  mode: "flow" | "final";
}

const COVER_STAGE_MS = 720;
const COVER_SWING_MS = 860;
const FIRST_LEAF_AT_MS = 480;
const FAST_READY_FINAL_AT_MS = 620;
const FLOW_SPAWN_INTERVAL_MS = 380;
const FLOW_LEAF_DURATION_MS = 820;
const FINAL_LEAF_DURATION_MS = 1280;
const FALLBACK_READY_MS = 14_000;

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
}: {
  line: LineSpec;
  textColor: string;
  opacity: number;
}) {
  return (
    <div
      className="flex items-center gap-[5px] sm:gap-[7px]"
      style={{ paddingLeft: line.indent ? "1.9em" : undefined }}
    >
      {line.segments.map((w, i) => (
        <span
          key={i}
          className="block h-[2.5px] rounded-full sm:h-[3px]"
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
  showForeEdge = false,
}: {
  pageIndex: number;
  title: string;
  author: string;
  paperColor: string;
  textColor: string;
  isDark: boolean;
  showForeEdge?: boolean;
}) {
  const blocks = PAGE_VARIANTS[Math.abs(pageIndex) % PAGE_VARIANTS.length]!;
  const inkOpacity = isDark ? 0.16 : 0.145;
  const headingOpacity = isDark ? 0.25 : 0.23;
  const runningHeader = pageIndex % 2 === 0 ? title : author || title;
  const pageNumber = 12 + pageIndex * 2;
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
      {/* Subtle left gutter shading near the book spine */}
      <div
        className="pointer-events-none absolute inset-y-0 left-0 w-10"
        style={{
          background: isDark
            ? "linear-gradient(to right, rgba(0,0,0,0.28), transparent)"
            : "linear-gradient(to right, rgba(38,28,16,0.065), transparent)",
        }}
      />

      <div className="mx-auto flex size-full max-w-[660px] flex-col px-7 pt-[calc(2.35rem+env(safe-area-inset-top,0px))] pb-[calc(2.1rem+env(safe-area-inset-bottom,0px))] sm:px-14 sm:py-12">
        {/* Fine editorial running head */}
        <div
          className="mb-8 flex items-center justify-between pb-2.5 sm:mb-10"
          style={{
            borderBottom: `1px solid ${isDark ? "rgba(255,255,255,0.065)" : "rgba(0,0,0,0.065)"}`,
            opacity: 0.36,
          }}
        >
          <span className="font-editorial-serif max-w-[72%] truncate text-[11px] tracking-[0.08em]">
            {runningHeader}
          </span>
          <span className="font-editorial-serif text-[10.5px] tracking-[0.14em] opacity-80">
            {chapterBadge}
          </span>
        </div>

        {/* Fine printed micro-typography body */}
        <div className="flex-1 space-y-6 overflow-hidden sm:space-y-7">
          {blocks.map((block, bIdx) => {
            if (block.kind === "heading") {
              return (
                <div key={bIdx} className="space-y-3 pt-1 pb-2.5">
                  {block.chapterLabel && (
                    <div
                      className="font-editorial-serif text-[11px] tracking-[0.26em]"
                      style={{ opacity: 0.34 }}
                    >
                      {block.chapterLabel}
                    </div>
                  )}
                  <div className="space-y-2.5">
                    {block.widths.map((w, i) => (
                      <div
                        key={i}
                        className="h-[4.5px] rounded-full sm:h-[5px]"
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
                  className="font-editorial-serif py-1 text-center text-[11px] tracking-[0.55em]"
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
                  className="ml-2 space-y-[15px] py-1 pl-4 sm:ml-4 sm:space-y-[17px]"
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
                    />
                  ))}
                </div>
              );
            }

            return (
              <div key={bIdx} className="space-y-[15px] sm:space-y-[17px]">
                {block.lines.map((line, lIdx) => (
                  <MicroInkLine
                    key={lIdx}
                    line={line}
                    textColor={textColor}
                    opacity={inkOpacity}
                  />
                ))}
              </div>
            );
          })}
        </div>

        {/* Bottom centered folio */}
        <div
          className="mt-5 text-center font-editorial-serif text-[11px] tabular-nums tracking-[0.18em]"
          style={{ opacity: 0.32 }}
        >
          — {pageNumber} —
        </div>
      </div>

      {/* Subtle layered fore-edge lines on the right side of the book block */}
      {showForeEdge && (
        <div
          className="pointer-events-none absolute inset-y-0 right-0 w-[5px]"
          style={{
            background: isDark
              ? "repeating-linear-gradient(to left, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, rgba(0,0,0,0.22) 1px, rgba(0,0,0,0.22) 2px)"
              : "repeating-linear-gradient(to left, rgba(45,35,20,0.09) 0px, rgba(45,35,20,0.09) 1px, rgba(255,255,255,0.25) 1px, rgba(255,255,255,0.25) 2px)",
          }}
        />
      )}
    </div>
  );
}

/**
 * Pure GPU-composited organic 3D book-opening & overlapping page-turn transition:
 * 1. Hardcover expands via FLIP translate3d/scale3d and glides smoothly open
 *    within the visible 0deg -> -106deg arc.
 * 2. While the book loads, finely typeset paper leaves lift in an overlapping
 *    wave (next leaf begins as previous leaf crosses mid-arc) with sweeping
 *    curvature sheen and moving cast shadows—eliminating mechanical stop-start steps.
 * 3. Once the real book page is painted underneath, the final leaf glides slowly
 *    open (1.28s) while its soft shadow sweeps across and uncovers the real text.
 */
export function BookOpeningOverlay() {
  const openingBook = useUiStore((s) => s.openingBook);
  const setOpeningBook = useUiStore((s) => s.setOpeningBook);
  const location = useLocation();

  const [expanded, setExpanded] = useState(false);
  const [coverHidden, setCoverHidden] = useState(false);
  const [staticUnderPage, setStaticUnderPage] = useState(0);
  const [revealingReal, setRevealingReal] = useState(false);
  const [leaves, setLeaves] = useState<TurningLeaf[]>([]);

  const readyRef = useRef(false);
  readyRef.current = Boolean(openingBook?.ready);

  const enteredReaderRef = useRef(false);
  const bookId = openingBook?.bookId ?? null;
  const startedAt = openingBook?.startedAt ?? null;

  // Cancel cleanly if user navigates away from the target book mid-load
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

  // Orchestrate overlapping cascade & slow velvet final reveal (keyed by startedAt)
  useEffect(() => {
    if (!startedAt) {
      setExpanded(false);
      setCoverHidden(false);
      setStaticUnderPage(0);
      setRevealingReal(false);
      setLeaves([]);
      return;
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      setOpeningBook(null);
      return;
    }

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
    enteredReaderRef.current = false;

    const launchFinalLeaf = (pageIndex: number) => {
      setRevealingReal(true);
      setLeaves((prev) => [...prev, { id: pageIndex, pageIndex, mode: "final" }]);
      addTimer(() => {
        setOpeningBook(null);
      }, FINAL_LEAF_DURATION_MS + 60);
    };

    const launchFlowStep = (pageIndex: number) => {
      if (readyRef.current) {
        launchFinalLeaf(pageIndex);
        return;
      }

      setStaticUnderPage(pageIndex + 1);
      setLeaves((prev) => [...prev, { id: pageIndex, pageIndex, mode: "flow" }]);

      // Prune finished leaf after its full arc completes
      addTimer(() => {
        setLeaves((prev) => prev.filter((item) => item.id !== pageIndex));
      }, FLOW_LEAF_DURATION_MS + 60);

      // Subtle organic variation (±24ms) so consecutive page turns breathe like wind
      const cadenceJitter = pageIndex % 2 === 0 ? 18 : -16;
      addTimer(() => {
        launchFlowStep(pageIndex + 1);
      }, FLOW_SPAWN_INTERVAL_MS + cadenceJitter);
    };

    frame1 = window.requestAnimationFrame(() => {
      frame2 = window.requestAnimationFrame(() => {
        if (!cancelled) setExpanded(true);
      });
    });

    // Unmount swung hardcover after it clears the left spine
    addTimer(() => {
      setCoverHidden(true);
    }, COVER_SWING_MS + 80);

    // Begin inner page wave smoothly while the cover is finishing its arc
    addTimer(() => {
      if (readyRef.current) {
        // Fast load: let cover finish opening, then slowly turn the single opening leaf to reveal the book
        addTimer(() => {
          launchFinalLeaf(0);
        }, Math.max(0, FAST_READY_FINAL_AT_MS - FIRST_LEAF_AT_MS));
      } else {
        launchFlowStep(0);
      }
    }, FIRST_LEAF_AT_MS);

    // Safety fallback so overlay can never hang on stalled networks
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

  if (!openingBook) return null;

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
      {/* Soft atmospheric scrim while book expands (clears before final page uncovers real book) */}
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

      {/* GPU FLIP Stage */}
      <div
        style={{
          position: "fixed",
          inset: 0,
          transformOrigin: "0 0",
          transform: stageTransform,
          transition: `transform ${COVER_STAGE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
          willChange: "transform",
        }}
      >
        {/* Static underneath book block (unmounts the instant final leaf starts so real text sits underneath) */}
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

        {/* Overlapping 3D turning inner paper leaves */}
        {leaves.map((leaf) => {
          const isFinal = leaf.mode === "final";
          const leafZ = Math.max(20, 500 - leaf.id);
          return (
            <div
              key={`${leaf.mode}-${leaf.id}`}
              className="pointer-events-none absolute inset-0"
              style={{ zIndex: leafZ }}
            >
              {/* Sweeping cast shadow gliding across the page underneath (including real book on final leaf) */}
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

              {/* Turning paper sheet */}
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

                {/* Sweeping curved-paper specular sheen band (simulates supple paper bend) */}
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

                {/* Warm ambient shading as leaf rotates away from overhead light */}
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

        {/* Swinging 3D Front Hardcover Leaf (visible 0deg -> -106deg arc so full ease-out is seen) */}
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
              transition: `transform ${COVER_SWING_MS}ms cubic-bezier(0.24, 0.82, 0.22, 1), opacity 220ms ease-out ${COVER_SWING_MS - 220}ms`,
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
            {/* Pivoting light glaze across cover */}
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
 * Mirror-reverse 3D book-closing & return-to-bookshelf transition:
 * 1. An inner page & front hardcover fold smoothly back from the left spine
 *    to close the book over the reading page.
 * 2. Once closed, the bookshelf mounts silently behind the cover and the book
 *    glides back via GPU FLIP directly into its exact slot on the shelf.
 * Also auto-triggers when returning from /books/:id to / via system/browser back.
 */
export function BookClosingOverlay() {
  const closingBook = useUiStore((s) => s.closingBook);
  const setClosingBook = useUiStore((s) => s.setClosingBook);
  const location = useLocation();
  const navigate = useNavigate();

  const [phase, setPhase] = useState<ClosingPhase>("closing");
  const [targetRect, setTargetRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [exactTarget, setExactTarget] = useState(true);

  const prevPathRef = useRef(location.pathname);

  // Auto-trigger reverse animation when exiting a book to bookshelf via browser/gesture back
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

  const startedAt = closingBook?.startedAt ?? null;
  const bookId = closingBook?.bookId ?? null;
  const alreadyOnShelf = closingBook?.alreadyOnShelf ?? false;

  useEffect(() => {
    if (!startedAt || !bookId) {
      setPhase("closing");
      setTargetRect(null);
      setExactTarget(true);
      return;
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      if (!alreadyOnShelf) navigate("/");
      setClosingBook(null);
      return;
    }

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
      // If bookshelf hasn't rendered its grid yet, retry once briefly before using fallback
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

  if (!closingBook) return null;

  const isDocking = phase === "docking" && targetRect !== null;
  const { paperColor, textColor, isDark, title, author, coverSrc } = closingBook;

  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);

  const stageTransform =
    isDocking && targetRect
      ? `translate3d(${targetRect.left}px, ${targetRect.top}px, 0px) scale3d(${Math.max(0.05, targetRect.width / vw)}, ${Math.max(0.05, targetRect.height / vh)}, 1)`
      : "translate3d(0px, 0px, 0px) scale3d(1, 1, 1)";

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[70]">
      {/* Atmospheric backdrop scrim softly fades away as the closed book returns to shelf */}
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: isDark ? "rgba(8, 8, 8, 0.52)" : "rgba(24, 20, 15, 0.22)",
          opacity: isDocking ? 0 : 1,
          transition: `opacity ${Math.round(CLOSE_DOCK_DURATION_MS * 0.82)}ms cubic-bezier(0.22, 1, 0.36, 1)`,
          willChange: "opacity",
        }}
      />

      {/* GPU FLIP Stage shrinking smoothly into exact bookshelf cover slot */}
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
        {/* Backing paper page when system-back already switched route to bookshelf */}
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

        {/* Sweeping soft shadow & folding inner page over the live reading page */}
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

        {/* Front Hardcover folding back to close the book, then gliding onto bookshelf */}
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
            seed={closingBook.bookId}
            title={title}
            author={author}
            coverSrc={coverSrc}
            className="size-full aspect-auto rounded-none shadow-none"
          />

          {/* Curved closing specular sheen sweeping left-to-right */}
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
