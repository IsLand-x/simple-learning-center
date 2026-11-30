import {
  BookOpen,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
} from "lucide-react";
import type { ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/ui-store";

const NAV_ITEMS = [
  { to: "/", label: "读书", icon: BookOpen, end: true },
  { to: "/settings", label: "设置", icon: Settings, end: false },
];

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const navCollapsed = useUiStore((s) => s.navCollapsed);
  const toggleNavCollapsed = useUiStore((s) => s.toggleNavCollapsed);
  const resolvedTheme = useUiStore((s) => s.resolvedTheme);
  const cycleTheme = useUiStore((s) => s.cycleTheme);

  const isReaderRoute = location.pathname.startsWith("/books/");

  const handleSignOut = async () => {
    try {
      await authClient.signOut();
      navigate("/login", { replace: true });
    } catch {
      toast.error("退出登录失败");
    }
  };

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-background text-foreground">
      {/* Desktop Left Sidebar (hidden on mobile <= 800px) */}
      <aside
        className={cn(
          "hidden md:flex shrink-0 flex-col justify-between border-r border-border bg-sidebar transition-[width] duration-150 select-none",
          navCollapsed ? "w-[60px]" : "w-[180px]",
        )}
      >
        <nav className="flex flex-col gap-1 p-2 pt-3" aria-label="主导航">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const link = (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] font-medium transition-colors",
                    navCollapsed && "justify-center px-0",
                    isActive
                      ? "bg-sidebar-accent text-foreground"
                      : "text-sidebar-foreground hover:bg-foreground/[0.045] dark:hover:bg-foreground/[0.07] hover:text-foreground",
                  )
                }
              >
                <Icon className="size-[17px] shrink-0 stroke-[1.8]" />
                {!navCollapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
            return navCollapsed ? (
              <Tooltip key={item.to}>
                <TooltipTrigger asChild>{link}</TooltipTrigger>
                <TooltipContent side="right">{item.label}</TooltipContent>
              </Tooltip>
            ) : (
              link
            );
          })}
        </nav>

        <div className="flex flex-col gap-1 border-t border-border/70 p-2">
          <button
            type="button"
            onClick={cycleTheme}
            title={resolvedTheme === "dark" ? "切换浅色模式" : "切换深色模式"}
            aria-label={resolvedTheme === "dark" ? "切换浅色模式" : "切换深色模式"}
            className={cn(
              "flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-[13px] text-sidebar-foreground transition-colors hover:bg-foreground/[0.045] dark:hover:bg-foreground/[0.07] hover:text-foreground",
              navCollapsed && "justify-center px-0",
            )}
          >
            {resolvedTheme === "dark" ? (
              <Sun className="size-4 shrink-0" />
            ) : (
              <Moon className="size-4 shrink-0" />
            )}
            {!navCollapsed && (
              <span className="truncate">{resolvedTheme === "dark" ? "浅色模式" : "深色模式"}</span>
            )}
          </button>

          <button
            type="button"
            onClick={toggleNavCollapsed}
            title={navCollapsed ? "展开侧栏" : "折叠侧栏"}
            aria-label={navCollapsed ? "展开侧栏" : "折叠侧栏"}
            className={cn(
              "flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-[13px] text-sidebar-foreground transition-colors hover:bg-foreground/[0.045] dark:hover:bg-foreground/[0.07] hover:text-foreground",
              navCollapsed && "justify-center px-0",
            )}
          >
            {navCollapsed ? (
              <PanelLeftOpen className="size-4 shrink-0" />
            ) : (
              <PanelLeftClose className="size-4 shrink-0" />
            )}
            {!navCollapsed && <span className="truncate">折叠侧栏</span>}
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            title="退出登录"
            aria-label="退出登录"
            className={cn(
              "flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-[13px] text-sidebar-foreground transition-colors hover:bg-foreground/[0.045] dark:hover:bg-foreground/[0.07] hover:text-foreground",
              navCollapsed && "justify-center px-0",
            )}
          >
            <LogOut className="size-4 shrink-0" />
            {!navCollapsed && <span className="truncate">退出登录</span>}
          </button>
        </div>
      </aside>

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <main className="min-h-0 flex-1 overflow-hidden">{children}</main>

        {/* Mobile bottom navigation bar (hidden on reader route) */}
        {!isReaderRoute && (
          <nav
            aria-label="底部导航"
            className="safe-pb flex shrink-0 items-center justify-around border-t border-border bg-sidebar/95 backdrop-blur md:hidden"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      "flex h-14 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
                      isActive ? "text-[#2383e2] dark:text-blue-400" : "text-muted-foreground",
                    )
                  }
                >
                  <Icon className="size-[19px]" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
