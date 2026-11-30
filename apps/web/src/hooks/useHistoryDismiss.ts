import { useEffect, useRef } from "react";

interface OverlayEntry {
  id: string;
  url: string;
  close: () => void;
}

const overlayStack: OverlayEntry[] = [];
let seq = 0;
let listenerBound = false;
let programmaticPopCount = 0;
let pendingCleanPops = 0;
let flushScheduled = false;

function currentUrlKey() {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function flushCleanPops() {
  flushScheduled = false;
  if (pendingCleanPops <= 0) return;
  const count = pendingCleanPops;
  pendingCleanPops = 0;
  programmaticPopCount += 1;
  window.history.go(-count);
}

function scheduleCleanPop() {
  pendingCleanPops += 1;
  if (flushScheduled) return;
  flushScheduled = true;
  queueMicrotask(flushCleanPops);
}

function handlePopState() {
  if (programmaticPopCount > 0) {
    programmaticPopCount -= 1;
    return;
  }
  const top = overlayStack[overlayStack.length - 1];
  if (!top) return;
  const stateOverlayId = (window.history.state as { __lcOverlayId?: string } | null)
    ?.__lcOverlayId;
  if (stateOverlayId !== top.id) {
    overlayStack.pop();
    top.close();
  }
}

function ensureListener() {
  if (listenerBound || typeof window === "undefined") return;
  listenerBound = true;
  window.addEventListener("popstate", handlePopState);
}

/**
 * Intercepts browser back / mobile edge swipe-back while an overlay, drawer,
 * sheet, or dialog is open so the gesture dismisses the topmost overlay instead
 * of navigating away from the current page.
 */
export function useHistoryDismiss(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    ensureListener();

    const id = `lc-ov-${++seq}`;
    const url = currentUrlKey();
    const entry: OverlayEntry = {
      id,
      url,
      close: () => onCloseRef.current(),
    };
    overlayStack.push(entry);

    const baseState =
      window.history.state && typeof window.history.state === "object"
        ? (window.history.state as Record<string, unknown>)
        : {};
    window.history.pushState({ ...baseState, __lcOverlayId: id }, "", window.location.href);

    return () => {
      const idx = overlayStack.indexOf(entry);
      if (idx === -1) {
        // Already popped via user's swipe-back / hardware Back button
        return;
      }
      overlayStack.splice(idx, 1);
      // Only pop our synthetic sentinel entry if the user stayed on the same route
      if (currentUrlKey() === entry.url) {
        scheduleCleanPop();
      }
    };
  }, [open]);
}
