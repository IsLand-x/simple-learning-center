interface ReaderTextCursorPalette {
  accentColor: string;
  paperColor: string;
  textColor: string;
}

// Windows accepts cursor bitmaps of at most 32 physical pixels; anything larger
// is rejected whole and the CSS fallback keyword (the thin system I-beam) is
// used instead. The declared SVG size is in CSS pixels, so Chromium scales it
// by the device scale factor before handing it to the OS. Clamp the rasterized
// size to 32 physical pixels so the custom cursor survives high-DPI displays.
const CURSOR_MAX_PHYSICAL_SIZE = 32;
const CURSOR_BASE_SIZE = 32;

export function createReaderTextSelectionCursor({
  accentColor,
  paperColor,
  textColor,
}: ReaderTextCursorPalette) {
  const size = Math.min(
    CURSOR_BASE_SIZE,
    Math.floor(CURSOR_MAX_PHYSICAL_SIZE / (window.devicePixelRatio || 1)),
  );
  const hotspot = Math.round(size / 2);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32"><g fill="none" stroke-linecap="round"><circle cx="16" cy="16" r="12" stroke="${textColor}" stroke-width="3"/><circle cx="16" cy="16" r="12" stroke="${paperColor}" stroke-width="1.5"/><path d="M12 5h8M16 5v22M12 27h8" stroke="${textColor}" stroke-width="6"/><path d="M12 5h8M16 5v22M12 27h8" stroke="${paperColor}" stroke-width="3.5"/><path d="M12 5h8M16 5v22M12 27h8" stroke="${accentColor}" stroke-width="1.5"/></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hotspot} ${hotspot}, text`;
}
