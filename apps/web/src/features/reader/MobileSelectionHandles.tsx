import { useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import {
  MOBILE_SELECTION_HANDLE_ANCHOR_OFFSET_Y,
  type MobileSelectionController,
  type MobileSelectionEndpoint,
  type MobileSelectionHandlesState,
} from "./mobile-selection";

interface PointerDragState {
  pointerId: number;
  endpoint: MobileSelectionEndpoint;
  grabOffsetX: number;
  grabOffsetY: number;
}

export function MobileSelectionHandles({
  handles,
  controllerRef,
}: {
  handles: MobileSelectionHandlesState;
  controllerRef: RefObject<MobileSelectionController | null>;
}) {
  const activeDragRef = useRef<PointerDragState | null>(null);

  const onPointerDown = (
    endpoint: MobileSelectionEndpoint,
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    activeDragRef.current = {
      pointerId: e.pointerId,
      endpoint,
      grabOffsetX: e.clientX - (rect.left + rect.width / 2),
      grabOffsetY: e.clientY - (rect.top + MOBILE_SELECTION_HANDLE_ANCHOR_OFFSET_Y),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    controllerRef.current?.startDrag(endpoint);
  };

  const onPointerMove = (
    endpoint: MobileSelectionEndpoint,
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    const drag = activeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId || drag.endpoint !== endpoint) return;
    e.preventDefault();
    e.stopPropagation();
    controllerRef.current?.moveDrag(
      endpoint,
      e.clientX - drag.grabOffsetX,
      e.clientY - drag.grabOffsetY,
    );
  };

  const onPointerUp = (
    endpoint: MobileSelectionEndpoint,
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    const drag = activeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId || drag.endpoint !== endpoint) return;
    e.preventDefault();
    e.stopPropagation();
    controllerRef.current?.endDrag(
      endpoint,
      e.clientX - drag.grabOffsetX,
      e.clientY - drag.grabOffsetY,
    );
    activeDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const onPointerCancel = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    activeDragRef.current = null;
    controllerRef.current?.cancelDrag();
  };

  const renderHandle = (endpoint: MobileSelectionEndpoint) => {
    const pos = handles[endpoint];
    if (!pos || (handles.dragging && handles.dragging !== endpoint)) return null;
    return (
      <button
        key={endpoint}
        type="button"
        aria-label={endpoint === "start" ? "拖动选区开头" : "拖动选区结尾"}
        style={{ left: pos.left, top: pos.top }}
        className="mobile-selection-handle pointer-events-auto absolute h-[46px] w-[42px] -translate-x-1/2 -translate-y-[22px] touch-none cursor-grab bg-transparent p-0 outline-none"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => onPointerDown(endpoint, e)}
        onPointerMove={(e) => onPointerMove(endpoint, e)}
        onPointerUp={(e) => onPointerUp(endpoint, e)}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onPointerCancel}
      />
    );
  };

  return (
    <div
      aria-label="调整文本选区"
      className="pointer-events-none absolute inset-0 z-[24] overflow-hidden"
    >
      {renderHandle("start")}
      {renderHandle("end")}
    </div>
  );
}
