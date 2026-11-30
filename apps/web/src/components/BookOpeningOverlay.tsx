import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { BookCover } from "@/components/BookCover";
import { useUiStore } from "@/stores/ui-store";

type Phase = "initial" | "cover-open" | "flipping" | "final-turn";

const COVER_STAGE_MS = 680;
const COVER_SWING_MS = 740;
const START_TURNING_AT_MS = 600;
const QUICK_TURN_MS = 520;
const FINAL_TURN_MS = 1050;
const FALLBACK_READY_MS = 14_000;

type LineSpec = {
  segments: number[];
  indent?: boolean;
};

type PageBlock =
  | { kind: "heading"; widths: number[]; ornament?: string }
  | { kind: "paragraph"; lines: LineSpec[] }
  | { kind: "quote"; lines: LineSpec[] }
  | { kind: "divider" };

/**
 * Four distinct editorial book-page layouts so every flipped leaf looks like
 * a real printed page rather than a blank sheet or generic skeleton.
 */
const PAGE_VARIANTS: PageBlock[][] = [
  // Variant 0: Chapter opening page
  [
    { kind: "heading", ornament: "—  I  —", widths: [38, 24] },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [28, 19, 24, 15] },
        { segments: [22, 31, 18, 24] },
        { segments: [34, 16, 28, 18] },
        { segments: [19, 27, 25, 22] },
        { segments: [30, 22, 16] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [24, 29, 17, 16] },
        { segments: [33, 21, 26, 15] },
        { segments: [18, 28, 24, 25] },
        { segments: [29, 19, 31, 14] },
        { segments: [25, 23, 27, 19] },
        { segments: [21, 18, 14] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [31, 18, 22, 15] },
        { segments: [26, 24, 19, 27] },
        { segments: [22, 30, 21, 20] },
        { segments: [28, 17, 23] },
      ],
    },
  ],
  // Variant 1: Classic flowing prose
  [
    {
      kind: "paragraph",
      lines: [
        { segments: [29, 21, 27, 18] },
        { segments: [23, 33, 19, 21] },
        { segments: [31, 17, 25, 22] },
        { segments: [19, 28, 23, 24] },
        { segments: [26, 22, 15] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [25, 22, 26, 13] },
        { segments: [32, 18, 24, 22] },
        { segments: [21, 29, 20, 26] },
        { segments: [27, 24, 28, 16] },
        { segments: [18, 31, 22, 23] },
        { segments: [24, 19, 29, 19] },
        { segments: [22, 26] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [28, 23, 19, 16] },
        { segments: [20, 30, 25, 21] },
        { segments: [33, 19, 22, 21] },
        { segments: [25, 27, 18, 22] },
        { segments: [19, 24, 16] },
      ],
    },
  ],
  // Variant 2: Prose with indented epigraph / blockquote
  [
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [26, 24, 21, 15] },
        { segments: [30, 20, 28, 18] },
        { segments: [22, 27, 24, 23] },
        { segments: [28, 19, 18] },
      ],
    },
    {
      kind: "quote",
      lines: [
        { segments: [32, 23, 27] },
        { segments: [24, 30, 21, 16] },
        { segments: [27, 22, 18] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [23, 28, 20, 15] },
        { segments: [31, 22, 25, 18] },
        { segments: [19, 29, 26, 22] },
        { segments: [27, 21, 23, 24] },
        { segments: [24, 28, 19, 18] },
        { segments: [21, 17] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [29, 20, 24, 13] },
        { segments: [25, 26, 21, 24] },
        { segments: [22, 19, 25] },
      ],
    },
  ],
  // Variant 3: Section break with centered fleuron
  [
    {
      kind: "paragraph",
      lines: [
        { segments: [27, 25, 20, 23] },
        { segments: [21, 31, 24, 19] },
        { segments: [29, 18, 26, 21] },
        { segments: [24, 22, 17] },
      ],
    },
    { kind: "divider" },
    { kind: "heading", widths: [30] },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [27, 21, 23, 15] },
        { segments: [32, 19, 27, 18] },
        { segments: [20, 28, 25, 23] },
        { segments: [26, 24, 20, 25] },
        { segments: [30, 22, 24, 17] },
        { segments: [23, 26, 15] },
      ],
    },
    {
      kind: "paragraph",
      lines: [
        { indent: true, segments: [24, 27, 19, 16] },
        { segments: [29, 21, 26, 19] },
        { segments: [22, 18, 21] },
      ],
    },
  ],
];

function InkLine({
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
      className="flex items-center gap-[7px] sm:gap-[9px]"
      style={{ paddingLeft: line.indent ? "2.1em" : undefined }}
    >
      {line.segments.map((w, i) => (
        <span
          key={i}
          className="block h-[6.5px] rounded-[2px] sm:h-[7.5px]"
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
  mirrored = false,
}: {
  pageIndex: number;
  title: string;
  author: string;
  paperColor: string;
  textColor: string;
  isDark: boolean;
  mirrored?: boolean;
}) {
  const blocks = PAGE_VARIANTS[Math.abs(pageIndex) % PAGE_VARIANTS.length]!;
  const inkOpacity = mirrored ? (isDark ? 0.045 : 0.04) : isDark ? 0.14 : 0.125;
  const headingOpacity = mirrored ? (isDark ? 0.06 : 0.05) : isDark ? 0.22 : 0.2;
  const runningHeader = pageIndex % 2 === 0 ? title : author || title;
  const pageNumber = 12 + pageIndex * 2;

  return (
    <div
      className="relative flex size-full flex-col overflow-hidden select-none"
      style={{
        backgroundColor: paperColor,
        color: textColor,
        transform: mirrored ? "scaleX(-1)" : undefined,
      }}
    >
      <div className="mx-auto flex size-full max-w-[680px] flex-col px-7 pt-[calc(2.25rem+env(safe-area-inset-top,0px))] pb-[calc(2rem+env(safe-area-inset-bottom,0px))] sm:px-14 sm:py-12">
        {/* Running header */}
        <div
          className="mb-7 flex items-center justify-between pb-2.5 sm:mb-9"
          style={{
            borderBottom: `1px solid ${isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)"}`,
            opacity: mirrored ? 0.08 : 0.32,
          }}
        >
          <span className="font-editorial-serif max-w-[70%] truncate text-[11px] tracking-[0.06em]">
            {runningHeader}
          </span>
          <span className="font-editorial-serif text-[10px] tracking-[0.12em] uppercase opacity-75">
            {pageIndex === 0 ? "序" : `Ch.${(pageIndex % 6) + 1}`}
          </span>
        </div>

        {/* Simulated printed typography body */}
        <div className="flex-1 space-y-6 overflow-hidden sm:space-y-7">
          {blocks.map((block, bIdx) => {
            if (block.kind === "heading") {
              return (
                <div key={bIdx} className="space-y-3 pt-1 pb-2">
                  {block.ornament && (
                    <div
                      className="font-editorial-serif text-[11px] tracking-[0.2em]"
                      style={{ opacity: mirrored ? 0.08 : 0.28 }}
                    >
                      {block.ornament}
                    </div>
                  )}
                  <div className="space-y-2.5">
                    {block.widths.map((w, i) => (
                      <div
                        key={i}
                        className="h-[11px] rounded-[2.5px] sm:h-[13px]"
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
                  className="font-editorial-serif py-1 text-center text-xs tracking-[0.45em]"
                  style={{ opacity: mirrored ? 0.08 : 0.3 }}
                >
                  · · ·
                </div>
              );
            }

            if (block.kind === "quote") {
              return (
                <div
                  key={bIdx}
                  className="ml-2 space-y-[12px] py-0.5 pl-4 sm:ml-4 sm:space-y-[14px]"
                  style={{
                    borderLeft: `2px solid ${
                      isDark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.13)"
                    }`,
                  }}
                >
                  {block.lines.map((line, lIdx) => (
                    <InkLine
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
              <div key={bIdx} className="space-y-[12px] sm:space-y-[14px]">
                {block.lines.map((line, lIdx) => (
                  <InkLine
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

        {/* Bottom folio page number */}
        <div
          className="mt-5 text-center font-editorial-serif text-[11px] tabular-nums tracking-[0.14em]"
          style={{ opacity: mirrored ? 0.08 : 0.28 }}
        >
          {pageNumber}
        </div>
      </div>

      {/* Subtle right page-edge shading */}
      <div
        className="pointer-events-none absolute inset-y-0 right-0 w-4"
        style={{
          background: isDark
            ? "linear-gradient(to left, rgba(0,0,0,0.22), transparent)"
            : "linear-gradient(to left, rgba(35,28,18,0.06), transparent)",
        }}
      />
    </div>
  );
}

/**
 * Pure GPU-composited 3D book-opening & loading-synced page-flip transition:
 * 1. Hardcover expands via FLIP translate3d/scale3d & swings open in 3D.
 * 2. While the EPUB downloads & lays out, textured book pages turn smoothly one by one.
 * 3. Once the real book page is rendered underneath, the final textured page turns
 *    slowly & deliberately away, physically uncovering the real book text.
 */
export function BookOpeningOverlay() {
  const openingBook = useUiStore((s) => s.openingBook);
  const setOpeningBook = useUiStore((s) => s.setOpeningBook);
  const location = useLocation();

  const [phase, setPhase] = useState<Phase>("initial");
  const [turnIndex, setTurnIndex] = useState(0);
  const [coverHidden, setCoverHidden] = useState(false);

  const readyRef = useRef(false);
  readyRef.current = Boolean(openingBook?.ready);

  const enteredReaderRef = useRef(false);
  const bookId = openingBook?.bookId ?? null;
  const startedAt = openingBook?.startedAt ?? null;

  // Cancel overlay if user navigates back away from the book mid-load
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

  // Main book-opening + continuous flipping choreography (keyed by startedAt so ready updates don't reset it)
  useEffect(() => {
    if (!startedAt) {
      setPhase("initial");
      setTurnIndex(0);
      setCoverHidden(false);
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

    setPhase("initial");
    setTurnIndex(0);
    setCoverHidden(false);
    enteredReaderRef.current = false;

    const triggerFinalTurn = () => {
      setPhase("final-turn");
      addTimer(() => {
        setOpeningBook(null);
      }, FINAL_TURN_MS + 40);
    };

    const scheduleNextFlip = (nextPage: number) => {
      if (readyRef.current) {
        triggerFinalTurn();
        return;
      }
      setPhase("flipping");
      setTurnIndex(nextPage);
      addTimer(() => {
        scheduleNextFlip(nextPage + 1);
      }, QUICK_TURN_MS);
    };

    frame1 = window.requestAnimationFrame(() => {
      frame2 = window.requestAnimationFrame(() => {
        if (!cancelled) setPhase("cover-open");
      });
    });

    // Remove the swung hardcover once it is safely off to the left
    addTimer(() => {
      setCoverHidden(true);
    }, COVER_SWING_MS + 80);

    // Begin inner page turning once hardcover has swung open
    addTimer(() => {
      if (readyRef.current) {
        // Book loaded very quickly: pause a tiny beat as cover settles, then slowly turn the final page
        addTimer(() => {
          triggerFinalTurn();
        }, 140);
      } else {
        scheduleNextFlip(1);
      }
    }, START_TURNING_AT_MS);

    // Hard safety fallback so the overlay can never get stuck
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

  const isExpanded = phase !== "initial";
  const isFlipping = phase === "flipping";
  const isFinalTurn = phase === "final-turn";
  const { rect, paperColor, textColor, isDark, title, author, coverSrc } = openingBook;

  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const scaleX = Math.max(0.05, rect.width / vw);
  const scaleY = Math.max(0.05, rect.height / vh);

  const stageTransform = isExpanded
    ? "translate3d(0px, 0px, 0px) scale3d(1, 1, 1)"
    : `translate3d(${rect.left}px, ${rect.top}px, 0px) scale3d(${scaleX}, ${scaleY}, 1)`;

  // Which simulated page sits statically beneath the current flipping leaf:
  // - Before flipping: page 0
  // - During flipping (turnIndex = k >= 1): active leaf is page k-1, under-page is page k
  // - During final-turn: NO static under-page (real book content underneath is uncovered directly!)
  const staticUnderPageIndex = isFlipping ? turnIndex : 0;
  const activeFlipPageIndex = isFlipping ? turnIndex - 1 : turnIndex;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[70]">
      {/* Atmospheric backdrop scrim (only before final reveal so real page shines cleanly) */}
      {!isFinalTurn && (
        <div
          className="absolute inset-0"
          style={{
            backgroundColor: isDark ? "rgba(10, 10, 10, 0.54)" : "rgba(25, 22, 18, 0.24)",
            opacity: isExpanded ? 1 : 0,
            transition: "opacity 520ms cubic-bezier(0.22, 1, 0.36, 1)",
            willChange: "opacity",
          }}
        />
      )}

      {/* GPU FLIP Stage: exact viewport size, scaled down to cover rect at frame 0 */}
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
        {/* Static underneath simulated paper page (hidden during final-turn so real book shows through!) */}
        {!isFinalTurn && (
          <div
            className="absolute inset-0"
            style={{
              backgroundColor: paperColor,
              boxShadow: isExpanded
                ? "0 20px 60px rgba(0,0,0,0.18)"
                : "0 14px 36px rgba(0,0,0,0.28)",
            }}
          >
            <SimulatedBookPage
              pageIndex={staticUnderPageIndex}
              title={title}
              author={author}
              paperColor={paperColor}
              textColor={textColor}
              isDark={isDark}
            />

            {/* Soft spine cast shadow fading out as the hardcover opens */}
            {!coverHidden && (
              <div
                className="pointer-events-none absolute inset-y-0 left-0 w-28"
                style={{
                  background: isDark
                    ? "linear-gradient(to right, rgba(0,0,0,0.52), transparent)"
                    : "linear-gradient(to right, rgba(35,28,18,0.18), transparent)",
                  opacity: isExpanded ? 0 : 0.9,
                  transition: "opacity 620ms ease-out",
                  willChange: "opacity",
                }}
              />
            )}
          </div>
        )}

        {/* Dynamic spine shadow cast onto the uncovered page (including the real book during final-turn) */}
        {(isFlipping || isFinalTurn) && (
          <div
            key={isFinalTurn ? "spine-final" : `spine-${turnIndex}`}
            className={`pointer-events-none absolute inset-y-0 left-0 w-36 ${
              isFinalTurn ? "animate-book-spine-shadow-final" : "animate-book-spine-shadow-quick"
            }`}
            style={{
              background: isDark
                ? "linear-gradient(to right, rgba(0,0,0,0.48) 0%, rgba(0,0,0,0.18) 45%, transparent 100%)"
                : "linear-gradient(to right, rgba(35,28,18,0.18) 0%, rgba(35,28,18,0.06) 48%, transparent 100%)",
              willChange: "opacity",
            }}
          />
        )}

        {/* Active 3D turning inner paper leaf (continuous quick turns while loading, slow final turn on ready) */}
        {(isFlipping || isFinalTurn) && (
          <div
            key={isFinalTurn ? "leaf-final" : `leaf-${turnIndex}`}
            className={isFinalTurn ? "animate-book-leaf-final" : "animate-book-leaf-quick"}
            style={{
              position: "absolute",
              inset: 0,
              transformOrigin: "left center",
              transformStyle: "preserve-3d",
              WebkitTransformStyle: "preserve-3d",
              willChange: "transform, opacity",
            }}
          >
            {/* Front face of turning paper leaf */}
            <div
              className="absolute inset-0"
              style={{
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
                boxShadow: isDark
                  ? "6px 0 28px rgba(0,0,0,0.45)"
                  : "6px 0 24px rgba(35,28,18,0.13)",
              }}
            >
              <SimulatedBookPage
                pageIndex={activeFlipPageIndex}
                title={title}
                author={author}
                paperColor={paperColor}
                textColor={textColor}
                isDark={isDark}
              />
              {/* Pivoting paper sheen / crease lighting */}
              <div
                className={`pointer-events-none absolute inset-0 ${
                  isFinalTurn ? "animate-book-leaf-glaze-final" : "animate-book-leaf-glaze-quick"
                }`}
                style={{
                  background: isDark
                    ? "linear-gradient(100deg, rgba(255,255,255,0.06) 0%, rgba(0,0,0,0) 46%, rgba(0,0,0,0.28) 100%)"
                    : "linear-gradient(100deg, rgba(255,255,255,0.26) 0%, rgba(0,0,0,0) 44%, rgba(35,28,18,0.14) 100%)",
                }}
              />
            </div>

            {/* Back face of turning paper leaf (subtle reverse bleed-through visible past 90deg) */}
            <div
              className="absolute inset-0"
              style={{
                transform: "rotateY(180deg)",
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
                backgroundColor: paperColor,
                boxShadow: isDark
                  ? "inset -28px 0 42px rgba(0,0,0,0.52)"
                  : "inset -28px 0 38px rgba(35,28,18,0.15)",
              }}
            >
              <SimulatedBookPage
                pageIndex={activeFlipPageIndex}
                title={title}
                author={author}
                paperColor={paperColor}
                textColor={textColor}
                isDark={isDark}
                mirrored
              />
            </div>
          </div>
        )}

        {/* Swinging 3D Front Hardcover Leaf */}
        {!coverHidden && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              transformOrigin: "left center",
              transformStyle: "preserve-3d",
              WebkitTransformStyle: "preserve-3d",
              transform: isExpanded
                ? "perspective(1500px) rotateY(-156deg)"
                : "perspective(1500px) rotateY(0deg)",
              transition: `transform ${COVER_SWING_MS}ms cubic-bezier(0.22, 0.88, 0.28, 1)`,
              willChange: "transform",
            }}
          >
            {/* Outer Front Cover Face */}
            <div
              className="absolute inset-0"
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
                className="absolute inset-0"
                style={{
                  background:
                    "linear-gradient(105deg, rgba(255,255,255,0.14) 0%, rgba(0,0,0,0) 44%, rgba(0,0,0,0.26) 100%)",
                  opacity: isExpanded ? 1 : 0,
                  transition: "opacity 560ms ease-out",
                }}
              />
            </div>

            {/* Inner Endpaper Back Face */}
            <div
              className="absolute inset-0"
              style={{
                transform: "rotateY(180deg)",
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
                backgroundColor: paperColor,
                boxShadow: isDark
                  ? "inset -22px 0 36px rgba(0,0,0,0.45)"
                  : "inset -22px 0 32px rgba(35,28,18,0.14)",
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
