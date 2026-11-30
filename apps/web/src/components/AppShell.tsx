import type { ReactNode } from "react";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="h-dvh w-screen overflow-hidden bg-background text-foreground">
      {children}
    </div>
  );
}
