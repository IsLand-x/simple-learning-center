import type {
  BookItem,
  BookPassage,
  HighlightItem,
  ReaderPreferences,
  TocItem,
} from "@learning-center/shared";
import * as epubcfi from "foliate-js/epubcfi.js";
import type {
  FoliateBook,
  FoliateRelocateDetail,
  FoliateTocItem,
  View as FoliateView,
} from "foliate-js/view.js";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { api } from "@/lib/api";
import { resolveReaderStyle } from "@/lib/reader-themes";
import {
  applyFoliateReaderLayout,
  applyFoliateReaderStyle,
  configureFoliateReader,
  createFoliateAnnotation,
  drawFoliateHighlight,
  getFoliateContents,
  rangeToViewportRect,
  type ReaderFoliateAnnotation,
} from "./foliate-adapter";
import { MobileSelectionHandles } from "./MobileSelectionHandles";
import {
  MOBILE_CUSTOM_SELECTION_CLASS,
  createAndroidCustomSelectionController,
  shouldUseCustomMobileSelection,
  type MobileSelectionController,
  type MobileSelectionHandlesState,
} from "./mobile-selection";
import {
  createTrackpadPageTurner,
  hasActiveSelection,
  isBlockedReaderTarget,
} from "./reader-gestures";

export interface ReaderSelectionEvent {
  text: string;
  cfi: string;
  chapter: string;
  page?: number;
  rect: { left: number; top: number; width: number; height: number };
}

export interface ReaderHighlightClickEvent {
  highlight: HighlightItem;
  rect: { left: number; top: number; width: number; height: number };
}

export interface ReaderLocationUpdate {
  progress: number;
  currentCfi?: string;
  currentChapter: string;
  currentPage?: number;
  totalPages?: number;
}

export interface ReaderSurfaceHandle {
  prev: () => Promise<void>;
  next: () => Promise<void>;
  goTo: (target: string | number | { fraction: number }) => Promise<void>;
  getCurrentVisibleText: () => string;
  clearSelection: () => void;
}

function mapFoliateToc(items: FoliateTocItem[] | undefined): TocItem[] {
  if (!items) return [];
  return items.map((item, idx) => ({
    id: item.id != null ? String(item.id) : `toc-${idx}-${item.href}`,
    href: item.href,
    label: item.label.trim(),
    ...(item.subitems?.length ? { subitems: mapFoliateToc(item.subitems) } : {}),
  }));
}

function normalizeHref(href: string) {
  return href.split("#")[0]?.replace(/^\.\//, "") ?? "";
}

async function extractAndUploadSearchIndex(book: BookItem, foliateBook: FoliateBook) {
  try {
    const status = await api.getSearchIndexStatus(book.id);
    if (status.ready && status.passageCount > 0) return;

    const tocFlat: Array<{ id: string; href: string; label: string }> = [];
    const visit = (items: TocItem[]) => {
      for (const item of items) {
        tocFlat.push({ id: item.id, href: normalizeHref(item.href), label: item.label });
        if (item.subitems?.length) visit(item.subitems);
      }
    };
    visit(book.toc);

    const passages: BookPassage[] = [];
    for (let sIdx = 0; sIdx < foliateBook.sections.length; sIdx += 1) {
      const section = foliateBook.sections[sIdx];
      if (!section?.createDocument) continue;
      let doc: Document;
      try {
        doc = await section.createDocument();
      } catch {
        continue;
      }
      const sectionHref = normalizeHref(section.id ?? "");
      const matchedTocs = tocFlat.filter((t) => t.href && sectionHref.endsWith(t.href));
      const chapterTitle = matchedTocs[0]?.label || `第 ${sIdx + 1} 节`;
      const chapterIds = matchedTocs.map((t) => t.id);

      const blocks = Array.from(
        doc.body?.querySelectorAll("p, li, blockquote, h1, h2, h3, h4, h5, h6") ?? [],
      );
      let pIdx = 0;
      for (const el of blocks) {
        const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
        if (text.length < 12) continue;
        let cfi: string | undefined;
        try {
          const range = doc.createRange();
          range.selectNodeContents(el);
          const local = epubcfi.fromRange(range);
          const base = section.cfi || epubcfi.fake.fromIndex(sIdx);
          cfi = epubcfi.joinIndir(base, local);
        } catch {
          // ignore
        }
        passages.push({
          id: `s${sIdx}-p${pIdx}`,
          chapter: chapterTitle,
          href: section.id ?? "",
          text: text.slice(0, 2000),
          sectionIndex: sIdx,
          ...(chapterIds.length ? { chapterIds } : {}),
          ...(cfi ? { cfi } : {}),
        });
        pIdx += 1;
      }
    }

    if (passages.length > 0) {
      await api.uploadSearchIndex({
        version: 3,
        bookId: book.id,
        fileSize: book.fileSize,
        passages,
      });
    }
  } catch {
    // Non-fatal background indexing
  }
}

export function ReaderPageSkeleton({
  paperColor,
  textColor,
  isDark,
}: {
  paperColor: string;
  textColor: string;
  isDark: boolean;
}) {
  const titleOpacity = isDark ? 0.14 : 0.11;
  const lineOpacity = isDark ? 0.095 : 0.075;

  return (
    <div
      aria-busy="true"
      aria-label="正在加载书籍内容"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
      style={{ backgroundColor: paperColor }}
    >
      <div className="mx-auto flex h-full w-full max-w-[680px] flex-col px-7 pt-10 pb-10 sm:px-14 sm:pt-14">
        <div className="animate-pulse space-y-8">
          {/* Chapter heading skeleton */}
          <div className="space-y-3">
            <div
              className="h-5 w-2/5 rounded-sm"
              style={{ backgroundColor: textColor, opacity: titleOpacity }}
            />
            <div
              className="h-3.5 w-1/4 rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
          </div>

          {/* Paragraph 1 */}
          <div className="space-y-3.5">
            <div
              className="ml-8 h-3.5 w-[calc(100%-2rem)] rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
            <div
              className="h-3.5 w-full rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
            <div
              className="h-3.5 w-[96%] rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
            <div
              className="h-3.5 w-[92%] rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
            <div
              className="h-3.5 w-3/5 rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
          </div>

          {/* Paragraph 2 */}
          <div className="space-y-3.5">
            <div
              className="ml-8 h-3.5 w-[calc(94%-2rem)] rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
            <div
              className="h-3.5 w-full rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
            <div
              className="h-3.5 w-[98%] rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
            <div
              className="h-3.5 w-[88%] rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
            <div
              className="h-3.5 w-[95%] rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
            <div
              className="h-3.5 w-1/2 rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
          </div>

          {/* Paragraph 3 */}
          <div className="space-y-3.5">
            <div
              className="ml-8 h-3.5 w-[calc(96%-2rem)] rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
            <div
              className="h-3.5 w-full rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
            <div
              className="h-3.5 w-[91%] rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
            <div
              className="h-3.5 w-2/3 rounded-sm"
              style={{ backgroundColor: textColor, opacity: lineOpacity }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export const EpubReaderSurface = forwardRef<
  ReaderSurfaceHandle,
  {
    book: BookItem;
    preferences: ReaderPreferences;
    highlights: HighlightItem[];
    compactLayout: boolean;
    onLocationChange: (loc: ReaderLocationUpdate) => void;
    onTocResolved?: (toc: TocItem[]) => void;
    onSelectText: (sel: ReaderSelectionEvent | null) => void;
    onClickHighlight: (evt: ReaderHighlightClickEvent) => void;
    onTapZone?: (zone: "left" | "center" | "right") => void;
  }
>(function EpubReaderSurface(
  {
    book,
    preferences,
    highlights,
    compactLayout,
    onLocationChange,
    onTocResolved,
    onSelectText,
    onClickHighlight,
    onTapZone,
  },
  ref,
) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<FoliateView | null>(null);
  const navQueueRef = useRef<Promise<void>>(Promise.resolve());
  const hydratedRef = useRef(false);

  const prefsRef = useRef(preferences);
  prefsRef.current = preferences;
  const compactRef = useRef(compactLayout);
  compactRef.current = compactLayout;
  const highlightsRef = useRef(highlights);
  highlightsRef.current = highlights;
  const onLocationRef = useRef(onLocationChange);
  onLocationRef.current = onLocationChange;
  const onTocRef = useRef(onTocResolved);
  onTocRef.current = onTocResolved;
  const onSelectRef = useRef(onSelectText);
  onSelectRef.current = onSelectText;
  const onHighlightClickRef = useRef(onClickHighlight);
  onHighlightClickRef.current = onClickHighlight;
  const onTapZoneRef = useRef(onTapZone);
  onTapZoneRef.current = onTapZone;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileSelectionHandles, setMobileSelectionHandles] =
    useState<MobileSelectionHandlesState | null>(null);
  const mobileSelectionRef = useRef<MobileSelectionController | null>(null);
  const syncedAnnotationsRef = useRef<Map<string, ReaderFoliateAnnotation>>(new Map());

  const enqueueNav = (task: () => Promise<void>) => {
    const next = navQueueRef.current.then(task, task);
    navQueueRef.current = next.catch(() => undefined);
    return next;
  };

  useImperativeHandle(ref, () => ({
    prev: () =>
      enqueueNav(async () => {
        mobileSelectionRef.current?.clear();
        onSelectRef.current(null);
        await viewRef.current?.prev();
      }),
    next: () =>
      enqueueNav(async () => {
        mobileSelectionRef.current?.clear();
        onSelectRef.current(null);
        await viewRef.current?.next();
      }),
    goTo: (target) =>
      enqueueNav(async () => {
        mobileSelectionRef.current?.clear();
        onSelectRef.current(null);
        const view = viewRef.current;
        if (!view) return;
        try {
          await view.goTo(target);
        } catch {
          if (typeof target === "string" && view.book?.toc) {
            const cleanTarget = normalizeHref(target);
            const findInToc = (items: FoliateTocItem[]): string | undefined => {
              for (const item of items) {
                if (normalizeHref(item.href).endsWith(cleanTarget)) return item.href;
                const nested = item.subitems ? findInToc(item.subitems) : undefined;
                if (nested) return nested;
              }
              return undefined;
            };
            const matched = findInToc(view.book.toc);
            if (matched) await view.goTo(matched);
          }
        }
      }),
    getCurrentVisibleText: () => {
      const contents = getFoliateContents(viewRef.current);
      return contents
        .map((c) => c.doc?.body?.innerText ?? c.doc?.body?.textContent ?? "")
        .join("\n\n")
        .slice(0, 14_000);
    },
    clearSelection: () => {
      mobileSelectionRef.current?.clear();
      viewRef.current?.deselect?.();
      for (const content of getFoliateContents(viewRef.current)) {
        content.doc?.getSelection()?.removeAllRanges();
      }
    },
  }));

  useEffect(() => {
    const host = hostRef.current;
    const surface = surfaceRef.current;
    if (!host) return;
    const abortController = new AbortController();
    let mounted = true;
    hydratedRef.current = false;
    setLoading(true);
    setError(null);

    const docCleanups = new Map<Document, () => void>();
    const trackpad = createTrackpadPageTurner({
      onTurnPage: (direction) => {
        void enqueueNav(async () => {
          onSelectRef.current(null);
          if (direction === "next") await viewRef.current?.next();
          else await viewRef.current?.prev();
        });
      },
    });
    surface?.addEventListener("wheel", trackpad.handleWheel, { passive: false });

    const boot = async () => {
      try {
        await import("foliate-js/view.js");
        const arrayBuffer = await api.fetchBookArrayBuffer(book.id, abortController.signal);
        if (!mounted) return;

        const file = new File([arrayBuffer], book.fileName || "book.epub", {
          type: "application/epub+zip",
        });

        host.innerHTML = "";
        const view = document.createElement("foliate-view") as FoliateView;
        view.style.display = "block";
        view.style.width = "100%";
        view.style.height = "100%";
        view.addEventListener("wheel", trackpad.handleWheel, { passive: false });
        host.appendChild(view);
        viewRef.current = view;

        view.addEventListener("draw-annotation", ((event: CustomEvent) => {
          const { draw, annotation } = event.detail as {
            draw: (fn: unknown) => void;
            annotation: ReaderFoliateAnnotation;
          };
          draw((rects: import("foliate-js/overlayer.js").FoliateOverlayRect[]) =>
            drawFoliateHighlight({
              rects,
              annotation,
              preferences: prefsRef.current,
            }),
          );
        }) as EventListener);

        view.addEventListener("show-annotation", ((event: CustomEvent) => {
          const { value, range } = event.detail as { value: string; range?: Range };
          const matched = highlightsRef.current.find((h) => h.cfi === value);
          if (!matched || !range) return;
          onHighlightClickRef.current({
            highlight: matched,
            rect: rangeToViewportRect(range),
          });
        }) as EventListener);

        view.addEventListener("load", ((event: CustomEvent) => {
          const { doc, index } = event.detail as { doc: Document; index: number };
          if (docCleanups.has(doc)) return;
          for (const [prevDoc, cleanup] of docCleanups) {
            if (prevDoc === doc) continue;
            cleanup();
            docCleanups.delete(prevDoc);
          }

          const useCustomAndroidSelection = shouldUseCustomMobileSelection(doc);
          let customSelection: MobileSelectionController | null = null;
          if (useCustomAndroidSelection) {
            doc.documentElement.classList.add(MOBILE_CUSTOM_SELECTION_CLASS);
            customSelection = createAndroidCustomSelectionController({
              view,
              doc,
              index,
              bookChapterFallback: book.currentChapter || "",
              getSurface: () => surfaceRef.current,
              getPreferences: () => prefsRef.current,
              onSelect: (sel) => onSelectRef.current(sel),
              onHandlesChange: (handles) => setMobileSelectionHandles(handles),
            });
            mobileSelectionRef.current = customSelection;
          } else {
            mobileSelectionRef.current = null;
            setMobileSelectionHandles(null);
          }

          let suppressTapUntil = 0;
          let touchStartX = 0;
          let touchStartY = 0;
          let touchViewportX = 0;
          let touchViewportY = 0;
          let holdTimer: number | null = null;
          let selectionDebounceTimer: number | null = null;

          const clearHoldTimer = () => {
            if (holdTimer !== null) {
              window.clearTimeout(holdTimer);
              holdTimer = null;
            }
          };

          const emitSelection = () => {
            if (useCustomAndroidSelection) return;
            const sel = doc.getSelection();
            if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
              onSelectRef.current(null);
              return;
            }
            const text = sel.toString().trim();
            if (!text) {
              onSelectRef.current(null);
              return;
            }
            const range = sel.getRangeAt(0);
            const cfi = view.getCFI(index, range);
            const loc = view.lastLocation;
            onSelectRef.current({
              text,
              cfi,
              chapter: loc?.tocItem?.label || book.currentChapter || "",
              page: loc?.location?.current != null ? loc.location.current + 1 : undefined,
              rect: rangeToViewportRect(range),
            });
          };

          const handleMouseUp = () => {
            if (useCustomAndroidSelection) return;
            window.setTimeout(emitSelection, 10);
          };

          const handleTouchStart = (e: TouchEvent) => {
            clearHoldTimer();
            const touch = e.changedTouches[0];
            if (!touch) return;
            touchStartX = touch.screenX;
            touchStartY = touch.screenY;
            const frameRect = doc.defaultView?.frameElement?.getBoundingClientRect();
            touchViewportX = (frameRect?.left ?? 0) + touch.clientX;
            touchViewportY = (frameRect?.top ?? 0) + touch.clientY;

            if (useCustomAndroidSelection && customSelection && e.touches.length === 1) {
              const target = e.target;
              if (isBlockedReaderTarget(target)) return;
              holdTimer = window.setTimeout(() => {
                holdTimer = null;
                const renderer = view.renderer as unknown as {
                  cancelTouchPaging?: () => void;
                };
                renderer?.cancelTouchPaging?.();
                const started = customSelection?.beginAtViewportPoint(
                  touchViewportX,
                  touchViewportY,
                );
                if (started) {
                  suppressTapUntil = performance.now() + 550;
                }
              }, 360);
            }
          };

          const handleTouchMove = (e: TouchEvent) => {
            const touch = e.changedTouches[0];
            if (!touch) return;
            const dx = Math.abs(touch.screenX - touchStartX);
            const dy = Math.abs(touch.screenY - touchStartY);
            if (dx >= 10 || dy >= 10) {
              clearHoldTimer();
              suppressTapUntil = performance.now() + 450;
            }
          };

          const handleTouchEnd = () => {
            clearHoldTimer();
            if (!useCustomAndroidSelection) {
              window.setTimeout(emitSelection, 120);
            }
          };

          const handleTouchCancel = () => {
            clearHoldTimer();
          };

          const handleContextMenu = (e: Event) => {
            if (!compactRef.current && !useCustomAndroidSelection) return;
            e.preventDefault();
            clearHoldTimer();
            if (useCustomAndroidSelection && customSelection) {
              e.stopImmediatePropagation();
              if (!customSelection.hasSelection()) {
                const renderer = view.renderer as unknown as {
                  cancelTouchPaging?: () => void;
                };
                renderer?.cancelTouchPaging?.();
                const started = customSelection.beginAtViewportPoint(
                  touchViewportX,
                  touchViewportY,
                );
                if (started) suppressTapUntil = performance.now() + 550;
              }
            }
          };

          const handleSelectionChange = () => {
            if (useCustomAndroidSelection) {
              // Scrub any stray native selection so Android OS ActionMode never appears
              const sel = doc.getSelection();
              if (sel?.rangeCount) sel.removeAllRanges();
              return;
            }
            const sel = doc.getSelection();
            if (!sel || sel.isCollapsed) {
              if (selectionDebounceTimer !== null) {
                window.clearTimeout(selectionDebounceTimer);
                selectionDebounceTimer = null;
              }
              onSelectRef.current(null);
            } else {
              if (selectionDebounceTimer !== null) {
                window.clearTimeout(selectionDebounceTimer);
              }
              selectionDebounceTimer = window.setTimeout(() => {
                selectionDebounceTimer = null;
                emitSelection();
              }, 140);
            }
          };

          // Tap-zone detection for native mobile immersive reading (ignores swipes, selections & links)
          const handleClick = (e: MouseEvent) => {
            if (useCustomAndroidSelection && customSelection?.hasSelection()) {
              if (performance.now() < suppressTapUntil) return;
              customSelection.clear();
              return;
            }
            if (!compactRef.current) return;
            if (performance.now() < suppressTapUntil) return;
            if (isBlockedReaderTarget(e.target)) return;
            if (hasActiveSelection(doc.getSelection())) return;
            const frameRect = doc.defaultView?.frameElement?.getBoundingClientRect();
            const viewportX = (frameRect?.left ?? 0) + e.clientX;
            const ratio = viewportX / Math.max(1, window.innerWidth);
            if (ratio < 0.22) onTapZoneRef.current?.("left");
            else if (ratio > 0.78) onTapZoneRef.current?.("right");
            else onTapZoneRef.current?.("center");
          };

          const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
              e.preventDefault();
              void enqueueNav(async () => {
                await view.prev();
              });
            } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
              e.preventDefault();
              void enqueueNav(async () => {
                await view.next();
              });
            }
          };

          doc.addEventListener("mouseup", handleMouseUp);
          doc.addEventListener("touchstart", handleTouchStart, { passive: true });
          doc.addEventListener("touchmove", handleTouchMove, { passive: true });
          doc.addEventListener("touchend", handleTouchEnd);
          doc.addEventListener("touchcancel", handleTouchCancel);
          doc.addEventListener("contextmenu", handleContextMenu);
          doc.addEventListener("selectionchange", handleSelectionChange);
          doc.addEventListener("click", handleClick);
          doc.addEventListener("keydown", handleKeyDown);
          doc.addEventListener("wheel", trackpad.handleWheel, { passive: false });

          docCleanups.set(doc, () => {
            clearHoldTimer();
            if (selectionDebounceTimer !== null) {
              window.clearTimeout(selectionDebounceTimer);
              selectionDebounceTimer = null;
            }
            customSelection?.clear();
            if (mobileSelectionRef.current === customSelection) {
              mobileSelectionRef.current = null;
            }
            doc.removeEventListener("mouseup", handleMouseUp);
            doc.removeEventListener("touchstart", handleTouchStart);
            doc.removeEventListener("touchmove", handleTouchMove);
            doc.removeEventListener("touchend", handleTouchEnd);
            doc.removeEventListener("touchcancel", handleTouchCancel);
            doc.removeEventListener("contextmenu", handleContextMenu);
            doc.removeEventListener("selectionchange", handleSelectionChange);
            doc.removeEventListener("click", handleClick);
            doc.removeEventListener("keydown", handleKeyDown);
            doc.removeEventListener("wheel", trackpad.handleWheel);
          });
        }) as EventListener);

        view.addEventListener("relocate", ((event: CustomEvent<FoliateRelocateDetail>) => {
          const detail = event.detail;
          if (!hydratedRef.current) return;
          const progress = Math.min(100, Math.max(0, (detail.fraction ?? 0) * 100));
          const currentPage =
            detail.location?.current != null ? detail.location.current + 1 : undefined;
          const totalPages = detail.location?.total ?? undefined;
          onLocationRef.current({
            progress,
            currentCfi: detail.cfi,
            currentChapter: detail.tocItem?.label || book.currentChapter || "",
            currentPage,
            totalPages,
          });
        }) as EventListener);

        await view.open(file);
        if (!mounted) {
          view.close();
          return;
        }

        configureFoliateReader(view, prefsRef.current, compactRef.current);

        if (view.book?.toc?.length && book.toc.length === 0) {
          onTocRef.current?.(mapFoliateToc(view.book.toc));
        }

        await view.init({
          lastLocation: book.currentCfi || undefined,
          showTextStart: !book.currentCfi,
        });

        if (!mounted) return;
        hydratedRef.current = true;
        setLoading(false);

        syncedAnnotationsRef.current.clear();
        for (const h of highlightsRef.current) {
          if (!h.cfi) continue;
          const ann = createFoliateAnnotation(h);
          syncedAnnotationsRef.current.set(h.id, ann);
          await view.addAnnotation(ann).catch(() => undefined);
        }

        if (view.book) {
          void extractAndUploadSearchIndex(book, view.book);
        }
      } catch (err) {
        if (abortController.signal.aborted || !mounted) return;
        setError(err instanceof Error ? err.message : "EPUB 加载失败");
        setLoading(false);
      }
    };

    void boot();

    return () => {
      mounted = false;
      abortController.abort();
      trackpad.dispose();
      surface?.removeEventListener("wheel", trackpad.handleWheel);
      for (const cleanup of docCleanups.values()) cleanup();
      docCleanups.clear();
      const view = viewRef.current;
      viewRef.current = null;
      syncedAnnotationsRef.current.clear();
      try {
        view?.removeEventListener("wheel", trackpad.handleWheel);
        view?.close();
      } catch {
        // ignore
      }
      if (host) host.innerHTML = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !hydratedRef.current) return;
    applyFoliateReaderLayout(view, compactLayout);
    applyFoliateReaderStyle(view, preferences, compactLayout);
    for (const content of getFoliateContents(view)) {
      content.overlayer?.redraw();
    }
    mobileSelectionRef.current?.redraw();
  }, [preferences, compactLayout]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !hydratedRef.current) return;

    const currentMap = syncedAnnotationsRef.current;
    const nextById = new Map(highlights.filter((h) => Boolean(h.cfi)).map((h) => [h.id, h]));

    const sync = async () => {
      for (const [id, ann] of currentMap.entries()) {
        const next = nextById.get(id);
        if (
          !next ||
          next.cfi !== ann.value ||
          next.comment !== ann.comment ||
          next.kind !== ann.kind
        ) {
          await view.deleteAnnotation(ann).catch(() => undefined);
          currentMap.delete(id);
        }
      }
      for (const [id, h] of nextById.entries()) {
        if (!currentMap.has(id)) {
          const ann = createFoliateAnnotation(h);
          currentMap.set(id, ann);
          await view.addAnnotation(ann).catch(() => undefined);
        }
      }
    };

    void sync();
  }, [highlights]);

  const resolvedStyle = resolveReaderStyle(preferences);

  return (
    <div
      ref={surfaceRef}
      className="relative size-full overflow-hidden overscroll-x-none select-text"
      style={{
        backgroundColor: resolvedStyle.paperColor,
        color: resolvedStyle.textColor,
      }}
    >
      <div
        ref={hostRef}
        className={`size-full transition-opacity duration-200 ease-out ${loading ? "opacity-0" : "opacity-100"}`}
      />

      {loading && !error && (
        <ReaderPageSkeleton
          paperColor={resolvedStyle.paperColor}
          textColor={resolvedStyle.textColor}
          isDark={resolvedStyle.isDark}
        />
      )}

      {mobileSelectionHandles && (
        <MobileSelectionHandles
          handles={mobileSelectionHandles}
          controllerRef={mobileSelectionRef}
        />
      )}

      {error && (
        <div
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm"
          style={{
            backgroundColor: resolvedStyle.paperColor,
            color: resolvedStyle.mutedTextColor,
          }}
        >
          <p className="font-medium" style={{ color: resolvedStyle.textColor }}>
            无法渲染电子书
          </p>
          <p className="max-w-sm text-xs">{error}</p>
        </div>
      )}
    </div>
  );
});
