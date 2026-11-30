import { useEffect, useState } from "react";
import { BookCover } from "@/components/BookCover";
import { useUiStore } from "@/stores/ui-store";

type Phase = "initial" | "opening" | "revealing";

/**
 * Pure GPU-composited 3D book-opening transition inspired by Apple Books:
 * uses FLIP translate3d/scale (zero layout thrash on mobile) plus an inline
 * perspective(1400px) rotateY cover swing around the left spine so it runs at
 * 60fps across iOS Safari, Android Chrome, and Desktop browsers.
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
      const done = window.setTimeout(() => setOpeningBook(null), 180);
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
    }, 720);

    const clearTimer = window.setTimeout(() => {
      setOpeningBook(null);
    }, 1060);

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

  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const scaleX = Math.max(0.05, rect.width / vw);
  const scaleY = Math.max(0.05, rect.height / vh);

  const stageTransform = isExpanded
    ? "translate3d(0px, 0px, 0px) scale3d(1, 1, 1)"
    : `translate3d(${rect.left}px, ${rect.top}px, 0px) scale3d(${scaleX}, ${scaleY}, 1)`;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[70]"
      style={{
        opacity: isRevealing ? 0 : 1,
        transition: "opacity 320ms ease-out",
        willChange: "opacity",
      }}
    >
      {/* Atmospheric backdrop scrim */}
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: isDark ? "rgba(10, 10, 10, 0.54)" : "rgba(25, 22, 18, 0.24)",
          opacity: isExpanded ? 1 : 0,
          transition: "opacity 560ms cubic-bezier(0.22, 1, 0.36, 1)",
          willChange: "opacity",
        }}
      />

      {/* GPU FLIP Stage: exact viewport size, scaled down to cover rect at frame 0 */}
      <div
        style={{
          position: "fixed",
          inset: 0,
          transformOrigin: "0 0",
          transform: stageTransform,
          transition: "transform 700ms cubic-bezier(0.22, 1, 0.36, 1)",
          willChange: "transform",
        }}
      >
        {/* Inside Paper Page revealed beneath the swinging hardcover */}
        <div
          className="absolute inset-0"
          style={{
            backgroundColor: paperColor,
            boxShadow: isExpanded
              ? "0 20px 60px rgba(0,0,0,0.18)"
              : "0 14px 36px rgba(0,0,0,0.28)",
          }}
        >
          {/* Soft spine cast shadow fading out as the cover swings open */}
          <div
            className="absolute inset-y-0 left-0 w-28"
            style={{
              background: isDark
                ? "linear-gradient(to right, rgba(0,0,0,0.5), transparent)"
                : "linear-gradient(to right, rgba(35,28,18,0.18), transparent)",
              opacity: isExpanded ? 0 : 0.9,
              transition: "opacity 640ms ease-out",
              willChange: "opacity",
            }}
          />
        </div>

        {/* Swinging 3D Front Hardcover Leaf (inline perspective prevents mobile flattening) */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            transformOrigin: "left center",
            transformStyle: "preserve-3d",
            WebkitTransformStyle: "preserve-3d",
            transform: isExpanded
              ? "perspective(1400px) rotateY(-152deg)"
              : "perspective(1400px) rotateY(0deg)",
            transition: "transform 760ms cubic-bezier(0.22, 0.88, 0.28, 1)",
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
              title={openingBook.title}
              author={openingBook.author}
              coverSrc={openingBook.coverSrc}
              className="size-full aspect-auto rounded-none shadow-none"
            />
            {/* Dynamic pivoting light glaze across the cover */}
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

          {/* Inner Endpaper Back Face (visible past 90 degrees of flip) */}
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
      </div>
    </div>
  );
}
