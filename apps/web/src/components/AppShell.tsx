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
  { to: "/", label: "书架", icon: BookOpen, end: true },
  { to: "/settings", label: "设置", icon: Settings, end: false },
];

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const navCollapsed = useUiStore((s) => s.navCollapsed);
  const toggleNavCollapsed = useUiStore((s) => s.toggleNavCollapsed);
  const resolvedTheme = useUiStore((s) => s.resolvedTheme);
  const cycleTheme = useUiStore((s) => s.cycleTheme);

  // Full-bleed immersive workspace for reader routes on both PC & mobile
  const isReaderRoute = location.pathname.startsWith("/books/");

  const handleSignOut = async () => {
    try {
      await authClient.signOut();
      navigate("/login", { replace: true });
    } catch {
      toast.error("退出登录失败");
    }
  };

  if (isReaderRoute) {
    return (
      <div className="h-dvh w-screen overflow-hidden bg-background text-foreground">
        {children}
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-background text-foreground">
      {/* Desktop Quiet Sidebar */}
      <aside
        className={cn(
          "hidden md:flex shrink-0 flex-col justify-between border-r border-border/65 bg-sidebar transition-[width] duration-200 select-none",
          navCollapsed ? "w-[56px]" : "w-[208px]",
        )}
      >
        <div className="flex flex-col">
          {/* Quiet editorial studio masthead */}
          <div
            className={cn(
              "flex h-13 items-center px-3.5",
              navCollapsed ? "justify-center px-0" : "justify-between",
            )}
          >
            {!navCollapsed ? (
              <span className="font-editorial-serif text-[15px] font-semibold tracking-tight text-foreground">
                个人书房
              </span>
            ) : (
              <BookOpen className="size-4 text-foreground/75 stroke-[1.75]" />
            )}
            {!navCollapsed && (
              <button
                type="button"
                onClick={toggleNavCollapsed}
                title="折叠侧栏"
                aria-label="折叠侧栏"
                className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
              >
                <PanelLeftClose className="size-4 stroke-[1.65]" />
              </button>
            )}
          </div>

          <nav className="flex flex-col gap-0.5 px-2 pt-1" aria-label="主导航">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const link = (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      "relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] transition-colors",
                      navCollapsed && "justify-center px-0",
                      isActive
                        ? "bg-foreground/[0.06] font-medium text-foreground"
                        : "text-sidebar-foreground hover:bg-foreground/[0.04] hover:text-foreground",
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        className={cn(
                          "size-[16px] shrink-0",
                          isActive ? "stroke-[2]" : "stroke-[1.65] opacity-75",
                        )}
                      />
                      {!navCollapsed && <span className="truncate">{item.label}</span>}
                    </>
                  )}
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
        </div>

        {/* Quiet compact footer controls */}
        <div
          className={cn(
            "flex border-t border-border/55 p-2",
            navCollapsed ? "flex-col items-center gap-1" : "items-center justify-between",
          )}
        >
          {navCollapsed && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={toggleNavCollapsed}
                  aria-label="展开侧栏"
                  className="flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
                >
                  <PanelLeftOpen className="size-4 stroke-[1.65]" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">展开侧栏</TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={cycleTheme}
                aria-label={resolvedTheme === "dark" ? "切换浅色模式" : "切换深色模式"}
                className={cn(
                  "flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground",
                  navCollapsed && "size-8 justify-center px-0",
                )}
              >
                {resolvedTheme === "dark" ? (
                  <Sun className="size-4 shrink-0 stroke-[1.65]" />
                ) : (
                  <Moon className="size-4 shrink-0 stroke-[1.65]" />
                )}
                {!navCollapsed && (
                  <span>{resolvedTheme === "dark" ? "浅色" : "深色"}</span>
                )}
              </button>
            </TooltipTrigger>
            {navCollapsed && (
              <TooltipContent side="right">
                {resolvedTheme === "dark" ? "切换浅色模式" : "切换深色模式"}
              </TooltipContent>
            )}
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={handleSignOut}
                aria-label="退出登录"
                className="flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
              >
                <LogOut className="size-4 stroke-[1.65]" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">退出登录</TooltipContent>
          </Tooltip>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <main className="min-h-0 flex-1 overflow-hidden">{children}</main>

        {/* Mobile Glass Bottom Navigation */}
        <nav
          aria-label="底部导航"
          className="safe-pb flex shrink-0 items-center justify-around border-t border-border/60 bg-background/88 backdrop-blur-md md:hidden"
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
                    "flex h-[52px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] transition-colors",
                    isActive ? "font-semibold text-foreground" : "text-muted-foreground/75",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className={cn("size-[19px]", isActive ? "stroke-[2.15]" : "stroke-[1.6]")} />
                    <span>{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
