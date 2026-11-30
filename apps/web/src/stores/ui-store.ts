import type { ThemeMode } from "@learning-center/shared";
import { create } from "zustand";

export type ResolvedTheme = "light" | "dark";
export interface BookOpeningTransition {
  bookId: string;
  title: string;
  author: string;
  coverSrc?: string;
  rect: { left: number; top: number; width: number; height: number };
  paperColor: string;
  textColor: string;
  isDark: boolean;
  startedAt: number;
  ready: boolean;
}

export interface BookSnapshot {
  bookId: string;
  title: string;
  author: string;
  coverSrc?: string;
  paperColor: string;
  textColor: string;
  isDark: boolean;
}

export interface BookClosingTransition extends BookSnapshot {
  startedAt: number;
  alreadyOnShelf: boolean;
}
export type ReaderRightPanelTab =
  | "ai"
  | "highlights"
  | "comments"
  | "glossary"
  | "discussions"
  | "mindmap"
  | "resources"
  | "search"
  | "trajectory";

function readStoredTheme(): ThemeMode {
  if (typeof window === "undefined") return "system";
  try {
    const v = window.localStorage.getItem("lc-theme-mode");
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {
    // ignore
  }
  return "system";
}

function readStoredNavCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem("lc-nav-collapsed") === "true";
  } catch {
    return false;
  }
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === "light" || mode === "dark") return mode;
  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

const initialTheme = readStoredTheme();

interface UiState {
  navCollapsed: boolean;
  themeMode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  activeRightPanel: ReaderRightPanelTab | null;
  lastRightPanel: ReaderRightPanelTab;
  tocOpen: boolean;
  mobileDrawerOpen: boolean;
  mobileTocOpen: boolean;
  commandSearchOpen: boolean;
  openingBook: BookOpeningTransition | null;
  closingBook: BookClosingTransition | null;
  activeBookSnapshot: BookSnapshot | null;

  setNavCollapsed: (collapsed: boolean) => void;
  toggleNavCollapsed: () => void;
  setThemeMode: (mode: ThemeMode) => void;
  setResolvedTheme: (resolved: ResolvedTheme) => void;
  cycleTheme: () => void;
  setActiveRightPanel: (panel: ReaderRightPanelTab | null) => void;
  toggleRightPanel: (panel?: ReaderRightPanelTab) => void;
  setTocOpen: (open: boolean) => void;
  toggleTocOpen: () => void;
  setMobileDrawerOpen: (open: boolean) => void;
  setMobileTocOpen: (open: boolean) => void;
  setCommandSearchOpen: (open: boolean) => void;
  setOpeningBook: (transition: BookOpeningTransition | null) => void;
  markOpeningBookReady: (bookId: string) => void;
  setClosingBook: (transition: BookClosingTransition | null) => void;
  setActiveBookSnapshot: (snapshot: BookSnapshot | null) => void;
}

export const useUiStore = create<UiState>((set, get) => ({
  navCollapsed: readStoredNavCollapsed(),
  themeMode: initialTheme,
  resolvedTheme: resolveTheme(initialTheme),
  // Keep book canvas serene & spacious by default; one click opens studio drawer
  activeRightPanel: null,
  lastRightPanel: "ai",
  tocOpen: false,
  mobileDrawerOpen: false,
  mobileTocOpen: false,
  commandSearchOpen: false,
  openingBook: null,
  closingBook: null,
  activeBookSnapshot: null,

  setNavCollapsed: (collapsed) => {
    try {
      window.localStorage.setItem("lc-nav-collapsed", String(collapsed));
    } catch {
      // ignore
    }
    set({ navCollapsed: collapsed });
  },
  toggleNavCollapsed: () => get().setNavCollapsed(!get().navCollapsed),

  setThemeMode: (mode) => {
    try {
      window.localStorage.setItem("lc-theme-mode", mode);
    } catch {
      // ignore
    }
    set({ themeMode: mode, resolvedTheme: resolveTheme(mode) });
  },
  setResolvedTheme: (resolved) => set({ resolvedTheme: resolved }),
  cycleTheme: () => {
    const current = resolveTheme(get().themeMode);
    get().setThemeMode(current === "dark" ? "light" : "dark");
  },

  setActiveRightPanel: (panel) =>
    set((s) => ({
      activeRightPanel: panel,
      lastRightPanel: panel ?? s.lastRightPanel,
    })),
  toggleRightPanel: (panel) =>
    set((s) => {
      const target = panel ?? s.lastRightPanel;
      if (s.activeRightPanel === target) {
        return { activeRightPanel: null };
      }
      return { activeRightPanel: target, lastRightPanel: target };
    }),
  setTocOpen: (open) => set({ tocOpen: open }),
  toggleTocOpen: () => set((s) => ({ tocOpen: !s.tocOpen })),
  setMobileDrawerOpen: (open) => set({ mobileDrawerOpen: open }),
  setMobileTocOpen: (open) => set({ mobileTocOpen: open }),
  setCommandSearchOpen: (open) => set({ commandSearchOpen: open }),
  setOpeningBook: (openingBook) =>
    set((s) => ({
      openingBook,
      closingBook: openingBook ? null : s.closingBook,
    })),
  markOpeningBookReady: (bookId) =>
    set((s) => {
      if (!s.openingBook || s.openingBook.bookId !== bookId || s.openingBook.ready) return s;
      return { openingBook: { ...s.openingBook, ready: true } };
    }),
  setClosingBook: (closingBook) =>
    set((s) => ({
      closingBook,
      openingBook: closingBook ? null : s.openingBook,
    })),
  setActiveBookSnapshot: (activeBookSnapshot) => set({ activeBookSnapshot }),
}));
