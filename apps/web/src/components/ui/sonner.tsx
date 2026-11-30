import { AlertCircle, CheckCircle2, Info, Loader2, TriangleAlert } from "lucide-react";
import { Toaster as SonnerToaster, type ToasterProps } from "sonner";

export function Toaster({ theme = "system", ...props }: ToasterProps) {
  return (
    <SonnerToaster
      theme={theme}
      position="bottom-center"
      offset={20}
      gap={8}
      duration={2600}
      icons={{
        success: <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />,
        error: <AlertCircle className="size-4 shrink-0 text-rose-400" />,
        warning: <TriangleAlert className="size-4 shrink-0 text-amber-400" />,
        info: <Info className="size-4 shrink-0 text-sky-400" />,
        loading: <Loader2 className="size-4 shrink-0 animate-spin text-[var(--toast-muted)]" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "pointer-events-auto flex w-fit min-w-[200px] max-w-[380px] items-center gap-2.5 rounded-[10px] bg-[var(--toast-bg)] px-3.5 py-2.5 text-[13px] leading-snug text-[var(--toast-fg)] ring-1 ring-[var(--toast-border)] shadow-[0_12px_32px_-4px_rgba(0,0,0,0.28),0_4px_12px_-2px_rgba(0,0,0,0.16)] dark:shadow-[0_16px_40px_-4px_rgba(0,0,0,0.6),0_4px_12px_-2px_rgba(0,0,0,0.35)]",
          title: "font-medium tracking-[-0.006em] text-[var(--toast-fg)]",
          description: "mt-0.5 text-[12px] text-[var(--toast-muted)]",
          content: "flex min-w-0 flex-1 flex-col",
          icon: "flex shrink-0 items-center justify-center",
        },
      }}
      {...props}
    />
  );
}
