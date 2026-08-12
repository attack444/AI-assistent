"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Bot,
  Gamepad2,
  Menu,
  Settings,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { Separator } from "@/components/ui/separator";

const NAV_ITEMS: {
  href: string;
  label: string;
  icon: typeof Activity;
  exact?: boolean;
}[] = [
  {
    href: "/admin",
    label: "Мониторинг VPS",
    icon: Activity,
    exact: true,
  },
  {
    href: "/admin/users",
    label: "Пользователи Neobrain",
    icon: Users,
  },
  {
    href: "/admin/5mb2",
    label: "Управление 5mb2.ru",
    icon: Gamepad2,
  },
  {
    href: "/admin/ai-logs",
    label: "Логи ИИ",
    icon: Bot,
  },
  {
    href: "/admin/settings",
    label: "Настройки",
    icon: Settings,
  },
  {
    href: "/neobrain/admin",
    label: "Биллинг (legacy)",
    icon: Activity,
  },
];

function NavLinks({
  onNavigate,
  className,
}: {
  onNavigate?: () => void;
  className?: string;
}) {
  const pathname = usePathname();

  return (
    <nav className={cn("flex flex-col gap-1", className)}>
      {NAV_ITEMS.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        const isExternal = item.href.startsWith("/neobrain");
        const className = cn(
          "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
          active
            ? "bg-sidebar-accent text-sidebar-accent-foreground"
            : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground"
        );

        if (isExternal) {
          return (
            <a
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              className={className}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </a>
          );
        }

        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={className}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function SidebarBrand() {
  return (
    <div className="flex items-center gap-2 px-3 py-1">
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground text-xs font-bold">
        NB
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold tracking-tight">
          NeoBrain Admin
        </p>
        <p className="truncate text-xs text-muted-foreground">Хостинг-панель</p>
      </div>
    </div>
  );
}

export function AdminSidebar() {
  const [open, setOpen] = React.useState(false);

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur md:hidden">
        <Button
          variant="ghost"
          size="icon"
          aria-label={open ? "Закрыть меню" : "Открыть меню"}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </Button>
        <SidebarBrand />
        <div className="ml-auto">
          <ThemeToggle />
        </div>
      </div>

      {/* Mobile drawer */}
      {open ? (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/50"
            aria-label="Закрыть меню"
            onClick={() => setOpen(false)}
          />
          <aside className="absolute left-0 top-0 flex h-full w-[min(100%,18rem)] flex-col border-r border-sidebar-border bg-sidebar p-4 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <SidebarBrand />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Закрыть"
                onClick={() => setOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <NavLinks onNavigate={() => setOpen(false)} />
            <div className="mt-auto pt-4">
              <Separator className="mb-3" />
              <p className="px-3 text-xs text-muted-foreground">
                neobrain.site · 5mb2.ru
              </p>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Desktop sidebar */}
      <aside className="hidden md:flex md:w-60 md:shrink-0 md:flex-col md:border-r md:border-sidebar-border md:bg-sidebar">
        <div className="flex h-14 items-center justify-between px-3">
          <SidebarBrand />
          <ThemeToggle />
        </div>
        <Separator />
        <div className="flex-1 overflow-y-auto p-3">
          <NavLinks />
        </div>
        <div className="border-t border-sidebar-border p-4">
          <p className="text-xs text-muted-foreground">
            Экосистема NeoBrain
          </p>
          <div className="mt-2 flex gap-2">
            <span className="rounded-lg bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary">
              NeoBrain
            </span>
            <span className="rounded-lg bg-accent-5mb2/15 px-2 py-0.5 text-[10px] font-medium text-accent-5mb2">
              5mb2
            </span>
          </div>
        </div>
      </aside>
    </>
  );
}
