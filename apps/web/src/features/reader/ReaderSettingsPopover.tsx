import type {
  ReaderDensity,
  ReaderFont,
  ReaderPreferences,
  ReaderTexture,
  ReaderTheme,
} from "@learning-center/shared";
import { Check, Minus, Plus, Type } from "lucide-react";
import { useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  READER_DENSITY_PRESETS,
  READER_TEXTURE_PRESETS,
  READER_THEME_PRESETS,
} from "@/lib/reader-themes";
import { READER_FONT_STACKS } from "@/lib/readerFonts";
import { cn } from "@/lib/utils";

const FONT_OPTIONS: Array<{ value: ReaderFont; label: string }> = [
  { value: "system-serif", label: "宋体" },
  { value: "source-serif", label: "思源宋体" },
  { value: "pingfang", label: "苹方" },
  { value: "sans", label: "黑体" },
  { value: "kai", label: "楷体" },
];

const LIGHT_PRESETS = READER_THEME_PRESETS.filter((p) => !p.isDark);
const DARK_PRESETS = READER_THEME_PRESETS.filter((p) => p.isDark);

function ReaderSettingsBody({
  preferences,
  onChange,
}: {
  preferences: ReaderPreferences;
  onChange: (patch: Partial<ReaderPreferences>) => void;
}) {
  const currentPreset = READER_THEME_PRESETS.find((p) => p.id === preferences.theme);
  const [themeGroup, setThemeGroup] = useState<"light" | "dark">(
    currentPreset?.isDark ? "dark" : "light",
  );

  const activeDensity: ReaderDensity = preferences.customStyle?.density ?? "balanced";
  const activeTexture: ReaderTexture = preferences.customStyle?.texture ?? "none";

  const updateDensity = (density: ReaderDensity) => {
    const preset = READER_DENSITY_PRESETS.find((d) => d.id === density);
    onChange({
      lineHeight: preset?.lineHeight ?? 1.8,
      customStyle: { ...preferences.customStyle, density },
    });
  };

  const updateTexture = (texture: ReaderTexture) => {
    onChange({
      customStyle: { ...preferences.customStyle, texture },
    });
  };

  const visibleThemes = themeGroup === "dark" ? DARK_PRESETS : LIGHT_PRESETS;

  return (
    <div className="space-y-4 text-popover-foreground">
      {/* Font Size */}
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-muted-foreground">字号</span>
        <div className="flex items-center gap-1 rounded-full bg-foreground/[0.045] p-0.5">
          <button
            type="button"
            disabled={preferences.fontSize <= 13}
            onClick={() => onChange({ fontSize: Math.max(13, preferences.fontSize - 1) })}
            aria-label="减小字号"
            className="flex h-7 w-9 cursor-pointer items-center justify-center rounded-full text-foreground transition-colors hover:bg-background disabled:opacity-35"
          >
            <Minus className="size-3.5" />
          </button>
          <span className="w-11 text-center text-xs font-medium tabular-nums">
            {preferences.fontSize}px
          </span>
          <button
            type="button"
            disabled={preferences.fontSize >= 28}
            onClick={() => onChange({ fontSize: Math.min(28, preferences.fontSize + 1) })}
            aria-label="增大字号"
            className="flex h-7 w-9 cursor-pointer items-center justify-center rounded-full text-foreground transition-colors hover:bg-background disabled:opacity-35"
          >
            <Plus className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Font Family with Live Typography Preview */}
      <div className="space-y-2">
        <span className="text-xs font-medium text-muted-foreground">字体</span>
        <div className="grid grid-cols-5 gap-1.5">
          {FONT_OPTIONS.map((f) => {
            const active = preferences.fontFamily === f.value;
            return (
              <button
                key={f.value}
                type="button"
                onClick={() => onChange({ fontFamily: f.value })}
                style={{ fontFamily: READER_FONT_STACKS[f.value] }}
                className={cn(
                  "flex h-9 cursor-pointer items-center justify-center rounded-lg border text-[12px] transition-all",
                  active
                    ? "border-foreground bg-foreground text-background font-medium"
                    : "border-border/75 text-foreground/85 hover:bg-foreground/[0.04]",
                )}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Density & Paragraph Rhythm */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-muted-foreground">行距密度</span>
          <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-foreground/[0.045] p-0.5">
            {READER_DENSITY_PRESETS.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => updateDensity(d.id)}
                className={cn(
                  "h-7 cursor-pointer rounded-md text-[11.5px] transition-all",
                  activeDensity === d.id
                    ? "bg-background font-medium text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="text-xs font-medium text-muted-foreground">段落样式</span>
          <div className="grid grid-cols-2 gap-0.5 rounded-lg bg-foreground/[0.045] p-0.5">
            {(
              [
                { value: "book", label: "缩进" },
                { value: "spaced", label: "留白" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChange({ paragraphStyle: opt.value })}
                className={cn(
                  "h-7 cursor-pointer rounded-md text-[11.5px] transition-all",
                  (preferences.paragraphStyle ?? "book") === opt.value
                    ? "bg-background font-medium text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Paper Texture */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">纸面纹理</span>
        <div className="flex items-center gap-1">
          {READER_TEXTURE_PRESETS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => updateTexture(t.id)}
              className={cn(
                "h-7 cursor-pointer rounded-full border px-2.5 text-[11.5px] transition-colors",
                activeTexture === t.id
                  ? "border-foreground bg-foreground text-background font-medium"
                  : "border-border/75 text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 20 Paper Themes Grouped by Light / Dark */}
      <div className="space-y-2.5 border-t border-border/60 pt-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">纸张主题</span>
          <div className="flex gap-3 text-xs">
            <button
              type="button"
              onClick={() => setThemeGroup("light")}
              className={cn(
                "cursor-pointer pb-0.5 transition-colors",
                themeGroup === "light"
                  ? "border-b-[1.5px] border-foreground font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              浅色 ({LIGHT_PRESETS.length})
            </button>
            <button
              type="button"
              onClick={() => setThemeGroup("dark")}
              className={cn(
                "cursor-pointer pb-0.5 transition-colors",
                themeGroup === "dark"
                  ? "border-b-[1.5px] border-foreground font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              夜读 ({DARK_PRESETS.length})
            </button>
          </div>
        </div>

        <div className="editorial-scroll grid max-h-48 grid-cols-4 gap-x-2 gap-y-2.5 overflow-y-auto py-1">
          {visibleThemes.map((preset) => {
            const active = preferences.theme === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onChange({ theme: preset.id as ReaderTheme })}
                className="group flex cursor-pointer flex-col items-center gap-1"
              >
                <span
                  className={cn(
                    "relative flex size-10 items-center justify-center rounded-full border text-[13px] font-editorial-serif transition-all",
                    active
                      ? "ring-2 ring-foreground ring-offset-2 ring-offset-popover border-transparent"
                      : "border-black/12 dark:border-white/15 group-hover:scale-105",
                  )}
                  style={{
                    backgroundColor: preset.paperColor,
                    color: preset.textColor,
                  }}
                >
                  {active ? <Check className="size-4 stroke-[2.2]" /> : "文"}
                </span>
                <span
                  className={cn(
                    "max-w-full truncate text-[10.5px]",
                    active ? "font-medium text-foreground" : "text-muted-foreground",
                  )}
                >
                  {preset.name}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function ReaderSettingsPopover({
  preferences,
  onChange,
  isMobile = false,
  open,
  onOpenChange,
  triggerClassName,
}: {
  preferences: ReaderPreferences;
  onChange: (patch: Partial<ReaderPreferences>) => void;
  isMobile?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  triggerClassName?: string;
}) {
  if (isMobile) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent showClose={false} className="p-5">
          <DialogTitle className="text-sm font-semibold">排版与纸张</DialogTitle>
          <ReaderSettingsBody preferences={preferences} onChange={onChange} />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="排版与纸张主题"
          aria-label="排版与纸张主题"
          className={cn(
            "flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors hover:bg-current/8",
            triggerClassName,
          )}
        >
          <Type className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[348px] p-4">
        <ReaderSettingsBody preferences={preferences} onChange={onChange} />
      </PopoverContent>
    </Popover>
  );
}
