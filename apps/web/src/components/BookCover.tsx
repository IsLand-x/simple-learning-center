import { useState } from "react";
import { cn } from "@/lib/utils";

// Six classical cloth-bound book palettes for books without cover art
const CLOTH_PALETTES = [
  { bg: "#2E3A36", text: "#EFECE4", border: "rgba(239,236,228,0.22)" }, // Deep Sage
  { bg: "#263242", text: "#EDEBE6", border: "rgba(237,235,230,0.22)" }, // Classic Navy
  { bg: "#6F3B2F", text: "#F5EFE6", border: "rgba(245,239,230,0.24)" }, // Terracotta
  { bg: "#4C2B33", text: "#F4ECE8", border: "rgba(244,236,232,0.22)" }, // Claret
  { bg: "#E7E1D3", text: "#2A2622", border: "rgba(42,38,34,0.16)" },    // Oatmeal Linen
  { bg: "#373532", text: "#ECE9E2", border: "rgba(236,233,226,0.20)" }, // Warm Charcoal
] as const;

function pickPalette(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return CLOTH_PALETTES[hash % CLOTH_PALETTES.length]!;
}

export function BookCover({
  seed,
  title,
  author,
  coverSrc,
  progress,
  interactive = false,
  className,
}: {
  seed: string;
  title: string;
  author?: string;
  coverSrc?: string | null;
  progress?: number;
  interactive?: boolean;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(coverSrc) && !imgFailed;
  const palette = pickPalette(seed || title);
  const pct = progress != null ? Math.min(100, Math.max(0, Math.round(progress))) : 0;

  return (
    <div
      data-book-cover=""
      className={cn(
        "book-cover-spine aspect-[2/3] w-full overflow-hidden bg-muted select-none",
        interactive && "book-cover-spine-interactive",
        className,
      )}
    >
      {showImage ? (
        <img
          src={coverSrc!}
          alt={title}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="size-full object-cover"
        />
      ) : (
        <div
          className="flex size-full flex-col justify-between p-3.5 pl-4.5"
          style={{ backgroundColor: palette.bg, color: palette.text }}
        >
          <div
            className="flex flex-1 flex-col justify-between border p-2.5"
            style={{ borderColor: palette.border }}
          >
            <div className="h-[1px] w-6 opacity-45" style={{ backgroundColor: palette.text }} />
            <h3 className="font-editorial-serif line-clamp-4 text-[13.5px] leading-[1.45] font-semibold tracking-wide">
              {title}
            </h3>
            <p className="truncate text-[10.5px] opacity-70">{author || "个人藏书"}</p>
          </div>
        </div>
      )}

      {/* Subtle bottom hairline reading progress indicator (only when > 0%) */}
      {pct > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[3] h-[2.5px] bg-black/20">
          <div
            className="h-full transition-all"
            style={{
              width: `${pct}%`,
              backgroundColor: "var(--editorial-amber)",
            }}
          />
        </div>
      )}
    </div>
  );
}
