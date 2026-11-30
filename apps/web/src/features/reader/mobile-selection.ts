import type { ReaderPreferences } from "@learning-center/shared";
import type { FoliateOverlayRect } from "foliate-js/overlayer.js";
import type { View as FoliateView } from "foliate-js/view.js";
import {
  drawFoliateActiveSelection,
  getFoliateContents,
  rangeToViewportRect,
} from "./foliate-adapter";

export const MOBILE_CUSTOM_SELECTION_CLASS = "learning-center-custom-mobile-selection";
export const MOBILE_SELECTION_HANDLE_ANCHOR_OFFSET_Y = 22;
const ACTIVE_SELECTION_KEY = "__lc_active_mobile_selection__";

export type MobileSelectionEndpoint = "start" | "end";

export interface MobileSelectionHandlePoint {
  left: number;
  top: number;
}

export interface MobileSelectionHandlesState {
  start: MobileSelectionHandlePoint | null;
  end: MobileSelectionHandlePoint | null;
  dragging: MobileSelectionEndpoint | null;
}

export interface SelectionBoundary {
  node: Node;
  offset: number;
}

export interface MobileSelectionController {
  hasSelection: () => boolean;
  beginAtViewportPoint: (clientX: number, clientY: number) => boolean;
  startDrag: (endpoint: MobileSelectionEndpoint) => void;
  moveDrag: (endpoint: MobileSelectionEndpoint, clientX: number, clientY: number) => void;
  endDrag: (endpoint: MobileSelectionEndpoint, clientX: number, clientY: number) => void;
  cancelDrag: () => void;
  redraw: () => void;
  clear: () => void;
}

/**
 * Android Chromium / WebView browsers always display the native OS floating
 * ActionMode toolbar whenever a native DOM Selection is active. Using a
 * custom non-native Range + Foliate Overlayer highlight + draggable handles
 * avoids the native toolbar cleanly while keeping full selection precision.
 */
export function shouldUseCustomMobileSelection(doc: Document): boolean {
  const ua = doc.defaultView?.navigator.userAgent ?? window.navigator.userAgent ?? "";
  return (
    /Android/i.test(ua) &&
    /(Chrome|Chromium|EdgA|; wv\)|SamsungBrowser|MiuiBrowser|HeyTapBrowser|VivoBrowser|HuaweiBrowser)/i.test(
      ua,
    ) &&
    !/(Firefox|FxiOS)/i.test(ua)
  );
}

interface CaretPositionLike {
  offsetNode: Node;
  offset: number;
}

function getCaretBoundaryAtDocPoint(
  doc: Document,
  docX: number,
  docY: number,
): SelectionBoundary | null {
  const docWithCaret = doc as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => CaretPositionLike | null;
  };
  if (typeof docWithCaret.caretRangeFromPoint === "function") {
    const r = docWithCaret.caretRangeFromPoint(docX, docY);
    if (r) return { node: r.startContainer, offset: r.startOffset };
  }
  if (typeof docWithCaret.caretPositionFromPoint === "function") {
    const p = docWithCaret.caretPositionFromPoint(docX, docY);
    if (p?.offsetNode) return { node: p.offsetNode, offset: p.offset };
  }
  return null;
}

function compareBoundaries(doc: Document, a: SelectionBoundary, b: SelectionBoundary): number {
  try {
    const ra = doc.createRange();
    ra.setStart(a.node, a.offset);
    ra.collapse(true);
    const rb = doc.createRange();
    rb.setStart(b.node, b.offset);
    rb.collapse(true);
    return ra.compareBoundaryPoints(Range.START_TO_START, rb);
  } catch {
    return 0;
  }
}

function createRangeBetween(
  doc: Document,
  a: SelectionBoundary,
  b: SelectionBoundary,
): Range | null {
  try {
    const cmp = compareBoundaries(doc, a, b);
    const first = cmp <= 0 ? a : b;
    const second = cmp <= 0 ? b : a;
    const range = doc.createRange();
    range.setStart(first.node, first.offset);
    range.setEnd(second.node, second.offset);
    return range;
  } catch {
    return null;
  }
}

function findWordRangeInTextNode(doc: Document, node: Text, offset: number): Range | null {
  const text = node.nodeValue ?? "";
  if (!text.trim()) return null;
  const clamped = Math.max(0, Math.min(text.length - 1, offset >= text.length ? text.length - 1 : offset));

  // Prefer Intl.Segmenter for accurate Chinese & English word segmentation
  const IntlWithSegmenter = Intl as typeof Intl & {
    Segmenter?: new (
      locales?: string,
      options?: { granularity: "word" | "grapheme" },
    ) => { segment: (input: string) => Iterable<{ segment: string; index: number; isWordLike?: boolean }> };
  };
  if (typeof IntlWithSegmenter.Segmenter === "function") {
    try {
      const seg = new IntlWithSegmenter.Segmenter("zh", { granularity: "word" });
      for (const part of seg.segment(text)) {
        const start = part.index;
        const end = start + part.segment.length;
        if (clamped >= start && clamped < end && part.segment.trim()) {
          const range = doc.createRange();
          range.setStart(node, start);
          range.setEnd(node, end);
          return range;
        }
      }
    } catch {
      // Fallback below
    }
  }

  // Fallback: expand 1-4 chars around caret
  let start = clamped;
  let end = Math.min(text.length, clamped + 1);
  const isWordChar = (ch: string) => /[A-Za-z0-9_-]/.test(ch);
  if (isWordChar(text[clamped] ?? "")) {
    while (start > 0 && isWordChar(text[start - 1] ?? "")) start -= 1;
    while (end < text.length && isWordChar(text[end] ?? "")) end += 1;
  } else {
    end = Math.min(text.length, start + 2);
  }
  const range = doc.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  return range;
}

function findFirstTextNode(root: Node): Text | null {
  if (root.nodeType === Node.TEXT_NODE && root.nodeValue?.trim()) return root as Text;
  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let cur = walker.nextNode();
  while (cur) {
    if (cur.nodeValue?.trim()) return cur as Text;
    cur = walker.nextNode();
  }
  return null;
}

function createWordRangeAtDocPoint(doc: Document, docX: number, docY: number): Range | null {
  const boundary = getCaretBoundaryAtDocPoint(doc, docX, docY);
  if (!boundary) return null;
  if (boundary.node.nodeType === Node.TEXT_NODE) {
    return findWordRangeInTextNode(doc, boundary.node as Text, boundary.offset);
  }
  const child =
    boundary.node.childNodes[boundary.offset] ??
    boundary.node.childNodes[Math.max(0, boundary.offset - 1)] ??
    boundary.node;
  const textNode = child ? findFirstTextNode(child) : null;
  if (!textNode) return null;
  return findWordRangeInTextNode(doc, textNode, 0);
}

function getBoundaryProbeRect(
  doc: Document,
  boundary: SelectionBoundary,
  direction: "after" | "before",
): DOMRect | null {
  const probe = doc.createRange();
  try {
    if (boundary.node.nodeType === Node.TEXT_NODE) {
      const length = boundary.node.nodeValue?.length ?? 0;
      if (!length) return null;
      if (direction === "after" && boundary.offset < length) {
        probe.setStart(boundary.node, boundary.offset);
        probe.setEnd(boundary.node, Math.min(length, boundary.offset + 1));
      } else if (boundary.offset > 0) {
        probe.setStart(boundary.node, boundary.offset - 1);
        probe.setEnd(boundary.node, boundary.offset);
      } else {
        probe.setStart(boundary.node, 0);
        probe.setEnd(boundary.node, Math.min(length, 1));
      }
    } else {
      const idx = Math.max(0, direction === "after" ? boundary.offset : boundary.offset - 1);
      const child = boundary.node.childNodes[idx];
      if (!child) return null;
      probe.selectNode(child);
    }
  } catch {
    return null;
  }
  return (
    Array.from(probe.getClientRects()).find((r) => r.width > 0 && r.height > 0) ?? null
  );
}

function computeHandlePositions(
  range: Range,
  doc: Document,
  surface: HTMLElement | null,
  dragging: MobileSelectionEndpoint | null,
): MobileSelectionHandlesState | null {
  if (!surface) return null;
  const frameRect = doc.defaultView?.frameElement?.getBoundingClientRect();
  if (!frameRect) return null;
  const surfaceRect = surface.getBoundingClientRect();

  const startRect = getBoundaryProbeRect(
    doc,
    { node: range.startContainer, offset: range.startOffset },
    "after",
  );
  const endRect = getBoundaryProbeRect(
    doc,
    { node: range.endContainer, offset: range.endOffset },
    "before",
  );

  const start = startRect
    ? {
        left: frameRect.left + startRect.left - surfaceRect.left,
        top: frameRect.top + startRect.bottom - surfaceRect.top,
      }
    : null;
  const end = endRect
    ? {
        left: frameRect.left + endRect.right - surfaceRect.left,
        top: frameRect.top + endRect.bottom - surfaceRect.top,
      }
    : null;

  if (!start && !end) return null;
  return { start, end, dragging };
}

export function createAndroidCustomSelectionController({
  view,
  doc,
  index,
  bookChapterFallback,
  getSurface,
  getPreferences,
  onSelect,
  onHandlesChange,
}: {
  view: FoliateView;
  doc: Document;
  index: number;
  bookChapterFallback: string;
  getSurface: () => HTMLElement | null;
  getPreferences: () => ReaderPreferences;
  onSelect: (
    payload: {
      text: string;
      cfi: string;
      chapter: string;
      page?: number;
      rect: { left: number; top: number; width: number; height: number };
    } | null,
  ) => void;
  onHandlesChange: (handles: MobileSelectionHandlesState | null) => void;
}): MobileSelectionController {
  let activeRange: Range | null = null;
  let dragFixed: SelectionBoundary | null = null;
  let draggingEndpoint: MobileSelectionEndpoint | null = null;

  const getOverlayer = () =>
    getFoliateContents(view).find((c) => c.doc === doc)?.overlayer ?? null;

  const scrubNative = () => {
    try {
      const sel = doc.defaultView?.getSelection();
      if (sel?.rangeCount) sel.removeAllRanges();
    } catch {
      // ignore
    }
  };

  const renderOverlay = () => {
    const overlayer = getOverlayer();
    if (!overlayer) return;
    overlayer.remove(ACTIVE_SELECTION_KEY);
    if (!activeRange) return;
    overlayer.add(
      ACTIVE_SELECTION_KEY,
      activeRange.cloneRange(),
      (rects: FoliateOverlayRect[]) =>
        drawFoliateActiveSelection({ rects, preferences: getPreferences() }),
    );
  };

  const emitActiveSelection = () => {
    if (!activeRange) {
      onHandlesChange(null);
      onSelect(null);
      return;
    }
    const text = activeRange.toString().trim();
    if (!text) {
      clear();
      return;
    }
    renderOverlay();
    onHandlesChange(computeHandlePositions(activeRange, doc, getSurface(), draggingEndpoint));
    try {
      const cfi = view.getCFI(index, activeRange);
      const loc = view.lastLocation;
      onSelect({
        text,
        cfi,
        chapter: loc?.tocItem?.label || bookChapterFallback,
        page: loc?.location?.current != null ? loc.location.current + 1 : undefined,
        rect: rangeToViewportRect(activeRange),
      });
    } catch {
      // ignore invalid range
    }
  };

  const viewportToDocPoint = (clientX: number, clientY: number) => {
    const frameRect = doc.defaultView?.frameElement?.getBoundingClientRect();
    return {
      x: clientX - (frameRect?.left ?? 0),
      y: clientY - (frameRect?.top ?? 0),
    };
  };

  const setTouchBlocked = (blocked: boolean) => {
    const renderer = view.renderer as unknown as {
      setTouchPagingBlocked?: (b: boolean) => void;
    };
    renderer?.setTouchPagingBlocked?.(blocked);
  };

  const clear = () => {
    activeRange = null;
    dragFixed = null;
    draggingEndpoint = null;
    getOverlayer()?.remove(ACTIVE_SELECTION_KEY);
    scrubNative();
    setTouchBlocked(false);
    onHandlesChange(null);
    onSelect(null);
  };

  const beginAtViewportPoint = (clientX: number, clientY: number) => {
    scrubNative();
    const { x, y } = viewportToDocPoint(clientX, clientY);
    const range = createWordRangeAtDocPoint(doc, x, y);
    if (!range || !range.toString().trim()) return false;
    activeRange = range;
    setTouchBlocked(true);
    try {
      navigator.vibrate?.(10);
    } catch {
      // ignore
    }
    emitActiveSelection();
    window.requestAnimationFrame(scrubNative);
    return true;
  };

  const updateDragPoint = (clientX: number, clientY: number) => {
    if (!dragFixed || !activeRange) return;
    const { x, y } = viewportToDocPoint(clientX, clientY);
    const moved = getCaretBoundaryAtDocPoint(doc, x, y);
    if (!moved) return;
    const nextRange = createRangeBetween(doc, dragFixed, moved);
    if (!nextRange || nextRange.collapsed || !nextRange.toString().trim()) return;
    activeRange = nextRange;
    emitActiveSelection();
  };

  const startDrag = (endpoint: MobileSelectionEndpoint) => {
    if (!activeRange) return;
    draggingEndpoint = endpoint;
    dragFixed =
      endpoint === "start"
        ? { node: activeRange.endContainer, offset: activeRange.endOffset }
        : { node: activeRange.startContainer, offset: activeRange.startOffset };
    onHandlesChange(computeHandlePositions(activeRange, doc, getSurface(), draggingEndpoint));
  };

  const moveDrag = (_endpoint: MobileSelectionEndpoint, clientX: number, clientY: number) => {
    updateDragPoint(clientX, clientY);
  };

  const endDrag = (_endpoint: MobileSelectionEndpoint, clientX: number, clientY: number) => {
    updateDragPoint(clientX, clientY);
    draggingEndpoint = null;
    dragFixed = null;
    if (activeRange) {
      onHandlesChange(computeHandlePositions(activeRange, doc, getSurface(), null));
    }
  };

  const cancelDrag = () => {
    draggingEndpoint = null;
    dragFixed = null;
    if (activeRange) {
      onHandlesChange(computeHandlePositions(activeRange, doc, getSurface(), null));
    }
  };

  const redraw = () => {
    if (!activeRange) return;
    renderOverlay();
    onHandlesChange(computeHandlePositions(activeRange, doc, getSurface(), draggingEndpoint));
  };

  return {
    hasSelection: () => Boolean(activeRange),
    beginAtViewportPoint,
    startDrag,
    moveDrag,
    endDrag,
    cancelDrag,
    redraw,
    clear,
  };
}
