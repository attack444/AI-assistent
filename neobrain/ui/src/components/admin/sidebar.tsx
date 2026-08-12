"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BrainCircuit,
  Gamepad2,
  Menu,
  ScrollText,
  Settings,
  Users,
  X,
  Server,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { Separator } from "@/components/ui/separator";

const NAV: {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  exact?: boolean;
}[] = [
  { href: "/admin", label: "Мониторинг VPS", icon: Activity, exact: true },
  { href: "/admin/users", label: "Пользователи Neobrain", icon: Users },
  { href: "/admin/5mb2", label: "Управление 5mb2.ru", icon: Gamepad2 },
  { href: "/admin/ai-logs", label: "Логи ИИ", icon: ScrollText },
  { href: "/admin/settings", label: "Настройки", icon: Settings },
];

function NavLinks({
  onNavigate,
  pathname,
}: {
  onNavigate?: () => void;
  pathname: string;
}) {
  return (
    <nav className="flex flex-col gap-1 p-3">
      {NAV.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
              active
                ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                : "text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
            )}
          >
            <Icon className="size-4 shrink-0" />
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function AdminSidebar() {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur md:hidden">
        <Button
          variant="outline"
          size="icon"
          aria-label={open ? "Закрыть меню" : "Открыть меню"}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X /> : <Menu />}
        </Button>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Server className="size-4 text-primary shrink-0" />
          <span className="truncate text-sm font-semibold">Хостинг-Админка</span>
        </div>
        <ThemeToggle />
      </div>

      {/* Mobile drawer overlay */}
      {open ? (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          aria-label="Закрыть меню"
          onClick={() => setOpen(false)}
        />
      ) : null}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-transform md:static md:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="hidden h-14 items-center gap-2 border-b border-sidebar-border px-4 md:flex">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <BrainCircuit className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">NeoBrain</div>
            <div className="truncate text-xs text-muted-foreground">
              Хостинг-Админка
            </div>
          </div>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </div>

        <div className="flex h-14 items-center justify-between border-b border-sidebar-border px-4 md:hidden">
          <span className="text-sm font-semibold">Меню</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Закрыть"
            onClick={() => setOpen(false)}
          >
            <X />
          </Button>
        </div>

        <NavLinks pathname={pathname} onNavigate={() => setOpen(false)} />

        <div className="mt-auto p-3">
          <Separator className="mb-3" />
          <Link
            href="/ide"
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            <BrainCircuit className="size-4" />
            Открыть IDE
          </Link>
        </div>
      </aside>
    </>
  );
}
