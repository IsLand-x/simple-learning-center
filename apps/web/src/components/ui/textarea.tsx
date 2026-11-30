import type { TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "flex min-h-[76px] w-full rounded-lg border border-border/80 bg-foreground/[0.02] px-3 py-2 text-base md:text-[13.5px] leading-relaxed placeholder:text-muted-foreground/75 focus-visible:outline-none focus-visible:bg-background focus-visible:border-foreground/35 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
