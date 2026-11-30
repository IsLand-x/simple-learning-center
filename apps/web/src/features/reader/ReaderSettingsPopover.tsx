import type { ReaderFont, ReaderPreferences, ReaderTheme } from "@learning-center/shared";
import { Minus, Plus, Type } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { READER_THEME_PRESETS } from "@/lib/reader-themes";
import { cn } from "@/lib/utils";

const FONT_OPTIONS: Array<{ value: ReaderFont; label: string }> = [
  { value: "system-serif", label: "系统宋体" },
  { value: "pingfang", label: "苹方无衬线" },
  { value: "sans", label: "黑体" },
  { value: "kai", label: "楷体" },
  { value: "source-serif", label: "思源宋体" },
];

export function ReaderSettingsPopover({
  preferences,
  onChange,
}: {
  preferences: ReaderPreferences;
  onChange: (patch: Partial<ReaderPreferences>) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" title="阅读样式与排版" aria-label="阅读样式与排版">
          <Type className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[320px] p-3.5 space-y-4">
        {/* Font Size */}
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">字号</span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon-sm"
              disabled={preferences.fontSize <= 13}
              onClick={() => onChange({ fontSize: Math.max(13, preferences.fontSize - 1) })}
            >
              <Minus className="size-3.5" />
            </Button>
            <span className="w-10 text-center text-xs tabular-nums font-medium">
              {preferences.fontSize}px
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              disabled={preferences.fontSize >= 28}
              onClick={() => onChange({ fontSize: Math.min(28, preferences.fontSize + 1) })}
            >
              <Plus className="size-3.5" />
            </Button>
          </div>
        </div>

        {/* Font Family */}
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-muted-foreground">字体</span>
          <div className="flex flex-wrap gap-1.5">
            {FONT_OPTIONS.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => onChange({ fontFamily: f.value })}
                className={cn(
                  "h-7 cursor-pointer rounded-md border px-2.5 text-xs transition-colors",
                  preferences.fontFamily === f.value
                    ? "border-foreground/30 bg-accent text-foreground font-medium"
                    : "border-border text-muted-foreground hover:bg-muted",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Paragraph Style */}
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">段落排版</span>
          <div className="flex gap-1 rounded-md bg-muted p-0.5">
            {(
              [
                { value: "book", label: "首行缩进" },
                { value: "spaced", label: "段间留白" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChange({ paragraphStyle: opt.value })}
                className={cn(
                  "h-6 cursor-pointer rounded px-2.5 text-xs transition-colors",
                  (preferences.paragraphStyle ?? "book") === opt.value
                    ? "bg-background text-foreground shadow-xs font-medium"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* 20 Preset Paper Themes */}
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-muted-foreground">纸张主题（独立于应用暗色）</span>
          <div className="grid grid-cols-5 gap-1.5 max-h-44 overflow-y-auto pr-0.5">
            {READER_THEME_PRESETS.map((preset) => {
              const active = preferences.theme === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.name}
                  onClick={() => onChange({ theme: preset.id as ReaderTheme })}
                  className={cn(
                    "flex h-10 cursor-pointer flex-col items-center justify-center rounded-md border text-[10px] font-medium transition-all",
                    active ? "ring-2 ring-foreground/40 border-transparent" : "border-border/70",
                  )}
                  style={{
                    backgroundColor: preset.paperColor,
                    color: preset.textColor,
                  }}
                >
                  {preset.name}
                </button>
              );
            })}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
