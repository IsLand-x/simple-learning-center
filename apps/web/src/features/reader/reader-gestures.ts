const TRACKPAD_GESTURE_IDLE_MS = 260;
const PAGE_TURN_THRESHOLD = 50;

export function isBlockedReaderTarget(target: EventTarget | null) {
  const element = target as Element | null;
  return Boolean(
    element &&
      typeof element.closest === "function" &&
      element.closest(
        'a, button, input, textarea, select, [contenteditable="true"], [role="button"], [role="link"], [role="slider"]',
      ),
  );
}

export function hasActiveSelection(selection: Selection | null | undefined) {
  return Boolean(selection && selection.rangeCount > 0 && !selection.isCollapsed);
}

function normalizedWheelDelta(event: WheelEvent) {
  const multiplier =
    event.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? 16
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
        ? Math.max(1, event.view?.innerWidth ?? window.innerWidth)
        : 1;
  return {
    x: event.deltaX * multiplier,
    y: event.deltaY * multiplier,
  };
}

/**
 * Handles Mac/PC trackpad two-finger horizontal swipe and mouse wheel paging
 * while suppressing inertial tails so a single swipe always turns one page.
 */
export function createTrackpadPageTurner({
  onTurnPage,
  horizontalOnly = false,
}: {
  onTurnPage: (direction: "next" | "prev") => void;
  horizontalOnly?: boolean;
}) {
  let lastEventAt: number | null = null;
  let axis: "x" | "y" | null = null;
  let accumulator = 0;
  let turned = false;
  let disposed = false;

  const handleWheel = (event: WheelEvent) => {
    if (disposed || event.ctrlKey || isBlockedReaderTarget(event.target)) return;
    const selection = (event.target as Node | null)?.ownerDocument?.defaultView?.getSelection();
    if (hasActiveSelection(selection)) return;

    const { x, y } = normalizedWheelDelta(event);
    if (!x && !y) return;

    const now = performance.now();
    if (lastEventAt === null || now - lastEventAt > TRACKPAD_GESTURE_IDLE_MS) {
      axis = Math.abs(x) > Math.abs(y) * 1.05 ? "x" : "y";
      accumulator = 0;
      turned = false;
    }

    if (horizontalOnly && axis !== "x") {
      return;
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    // Absorb the entire gesture including its inertial tail so a fast flick turns exactly 1 page.
    lastEventAt = now;
    if (turned) return;

    const delta = axis === "x" ? x : y;
    if (accumulator * delta < 0) accumulator = 0;
    accumulator += delta;
    if (Math.abs(accumulator) < PAGE_TURN_THRESHOLD) return;

    turned = true;
    onTurnPage(accumulator > 0 ? "next" : "prev");
  };

  return {
    handleWheel,
    dispose: () => {
      disposed = true;
    },
  };
}
