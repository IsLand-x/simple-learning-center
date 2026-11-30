import { useEffect, useState } from "react";
import { BookCover } from "@/components/BookCover";
import { useUiStore } from "@/stores/ui-store";

type Phase = "initial" | "opening" | "revealing";

/**
 * Tactile 3D book-opening transition inspired by Apple Books:
 * expands smoothly from the clicked cover's exact viewport rect while swinging
 * the front hardcover open around its left spine, revealing the active reader
 * paper surface underneath before fading cleanly into ReaderPage.
 */
export function BookOpeningOverlay() {
  const openingBook = useUiStore((s) => s.openingBook);
  const setOpeningBook = useUiStore((s) => s.setOpeningBook);
  const [phase, setPhase] = useState<Phase>("initial");

  useEffect(() => {
    if (!openingBook) {
      setPhase("initial");
      return;
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      setPhase("revealing");
      const done = window.setTimeout(() => setOpeningBook(null), 160);
      return () => window.clearTimeout(done);
    }

    setPhase("initial");
    let frame2 = 0;
    const frame1 = window.requestAnimationFrame(() => {
      frame2 = window.requestAnimationFrame(() => {
        setPhase("opening");
      });
    });

    const revealTimer = window.setTimeout(() => {
      setPhase("revealing");
    }, 430);

    const clearTimer = window.setTimeout(() => {
      setOpeningBook(null);
    }, 670);

    return () => {
      window.cancelAnimationFrame(frame1);
      window.cancelAnimationFrame(frame2);
      window.clearTimeout(revealTimer);
      window.clearTimeout(clearTimer);
    };
  }, [openingBook, setOpeningBook]);

  if (!openingBook) return null;

  const isExpanded = phase !== "initial";
  const isRevealing = phase === "revealing";
  const { rect, paperColor, isDark } = openingBook;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[70] overflow-hidden"
      style={{
        opacity: isRevealing ? 0 : 1,
        transition: "opacity 230ms ease-out",
      }}
    >
      {/* Subtle atmospheric backdrop scrim */}
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: isDark ? "rgba(10, 10, 10, 0.52)" : "rgba(25, 22, 18, 0.24)",
          opacity: isExpanded ? 1 : 0,
          transition: "opacity 360ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      />

      {/* 3D Book Stage expanding smoothly from the clicked cover's rect to full screen */}
      <div
        style={{
          position: "fixed",
          left: isExpanded ? 0 : rect.left,
          top: isExpanded ? 0 : rect.top,
          width: isExpanded ? "100vw" : rect.width,
          height: isExpanded ? "100dvh" : rect.height,
          borderRadius: isExpanded ? 0 : "2px 6px 6px 2px",
          perspective: "1800px",
          perspectiveOrigin: "0% 50%",
          boxShadow: isExpanded
            ? "0 24px 64px -12px rgba(0,0,0,0.22)"
            : "0 8px 24px -6px rgba(0,0,0,0.24)",
          transition: [
            "left 440ms cubic-bezier(0.22, 1, 0.36, 1)",
            "top 440ms cubic-bezier(0.22, 1, 0.36, 1)",
            "width 440ms cubic-bezier(0.22, 1, 0.36, 1)",
            "height 440ms cubic-bezier(0.22, 1, 0.36, 1)",
            "border-radius 440ms cubic-bezier(0.22, 1, 0.36, 1)",
          ].join(", "),
        }}
      >
        {/* Inside Paper Page revealed as the hardcover swings open */}
        <div
          className="absolute inset-0 overflow-hidden"
          style={{
            backgroundColor: paperColor,
            borderRadius: "inherit",
          }}
        >
          {/* Soft spine shadow cast by the opening front cover */}
          <div
            className="absolute inset-y-0 left-0 w-24"
            style={{
              background: isDark
                ? "linear-gradient(to right, rgba(0,0,0,0.45), transparent)"
                : "linear-gradient(to right, rgba(35,28,18,0.16), transparent)",
              opacity: isExpanded ? 0 : 0.85,
              transition: "opacity 420ms ease-out",
            }}
          />
        </div>

        {/* Swinging 3D Front Hardcover Leaf hinged along the left spine */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            transformOrigin: "left center",
            transformStyle: "preserve-3d",
            transform: isExpanded ? "rotateY(-148deg)" : "rotateY(0deg)",
            transition: "transform 460ms cubic-bezier(0.24, 0.88, 0.28, 1)",
            borderRadius: "inherit",
          }}
        >
          {/* Outer Front Cover Face */}
          <div
            className="absolute inset-0 overflow-hidden"
            style={{
              backfaceVisibility: "hidden",
              WebkitBackfaceVisibility: "hidden",
              borderRadius: "inherit",
            }}
          >
            <BookCover
              seed={openingBook.bookId}
              title={openingBook.title}
              author={openingBook.author}
              coverSrc={openingBook.coverSrc}
              className="size-full aspect-auto"
            />
            {/* Dynamic lighting glaze across the cover as it pivots away from the light */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(105deg, rgba(255,255,255,0.12) 0%, rgba(0,0,0,0) 45%, rgba(0,0,0,0.22) 100%)",
                opacity: isExpanded ? 1 : 0,
                transition: "opacity 360ms ease-out",
              }}
            />
          </div>

          {/* Inner Endpaper Back Face (visible once cover flips past 90 degrees) */}
          <div
            className="absolute inset-0"
            style={{
              transform: "rotateY(180deg)",
              backfaceVisibility: "hidden",
              WebkitBackfaceVisibility: "hidden",
              backgroundColor: paperColor,
              borderRadius: "inherit",
              boxShadow: isDark
                ? "inset -18px 0 32px rgba(0,0,0,0.4)"
                : "inset -18px 0 28px rgba(35,28,18,0.12)",
            }}
          />
        </div>
      </div>
    </div>
  );
}
