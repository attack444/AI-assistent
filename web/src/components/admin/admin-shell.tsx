"use client";

import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { LogOutIcon, MenuIcon, TerminalIcon, UserIcon } from "lucide-react";

import { BrandMark } from "@/components/admin/brand-mark";
import { NAV_ITEMS, isNavItemActive } from "@/components/admin/nav";
import { SidebarNav } from "@/components/admin/sidebar-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerPathname, setDrawerPathname] = useState(pathname);

  // Any navigation — a link inside the drawer, the back button — must not leave
  // a stale drawer covering the screen. Resetting during render rather than in
  // an effect avoids a frame where the old drawer is still painted.
  if (drawerPathname !== pathname) {
    setDrawerPathname(pathname);
    setDrawerOpen(false);
  }

  const current = NAV_ITEMS.find((item) => isNavItemActive(item, pathname));

  return (
    <div className="flex min-h-svh w-full">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r bg-sidebar md:flex">
        <div className="flex h-14 shrink-0 items-center border-b px-4">
          <BrandMark />
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          <SidebarNav />
        </div>
        <SidebarFooter />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col md:pl-64">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-3 backdrop-blur-md supports-backdrop-filter:bg-background/60 sm:px-4 md:px-6">
          <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="md:hidden"
                aria-label="Открыть меню"
              >
                <MenuIcon />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              showCloseButton={false}
              className="w-[17rem] gap-0 p-0"
            >
              <SheetTitle className="sr-only">Меню админки</SheetTitle>
              <SheetDescription className="sr-only">
                Навигация по разделам хостинг-админки
              </SheetDescription>
              <div className="flex h-14 shrink-0 items-center border-b px-4">
                <BrandMark />
              </div>
              <div className="flex-1 overflow-y-auto p-3">
                <SidebarNav onNavigate={() => setDrawerOpen(false)} />
              </div>
              <SidebarFooter />
            </SheetContent>
          </Sheet>

          <div className="flex min-w-0 flex-1 flex-col">
            <h1 className="truncate font-heading text-sm font-medium">
              {current?.label ?? "Админка"}
            </h1>
            <p className="hidden truncate text-xs text-muted-foreground sm:block">
              {current?.description}
            </p>
          </div>

          <Button
            asChild
            variant="outline"
            size="sm"
            className="hidden sm:inline-flex"
          >
            <Link href="/ide">
              <TerminalIcon data-icon="inline-start" />
              ИИ-IDE
            </Link>
          </Button>
          <ThemeToggle />
          <AccountMenu />
        </header>

        <main className="min-w-0 flex-1 px-3 py-4 sm:px-4 md:px-6 md:py-6">
          {children}
        </main>
      </div>
    </div>
  );
}

function SidebarFooter() {
  return (
    <div className="shrink-0 border-t p-3">
      <div className="rounded-lg border bg-card p-3">
        <p className="text-xs font-medium">vps-neobrain-01</p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          Selectel · Москва · 8 vCPU / 32 ГБ
        </p>
        <div className="mt-2 flex items-center gap-1.5">
          <span className="relative flex size-1.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-75" />
            <span className="relative inline-flex size-1.5 rounded-full bg-success" />
          </span>
          <span className="text-[11px] text-muted-foreground">
            Все сервисы онлайн
          </span>
        </div>
      </div>
    </div>
  );
}

function AccountMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="rounded-full"
          aria-label="Аккаунт"
        >
          <Avatar className="size-7">
            <AvatarFallback className="bg-brand-gradient text-[11px] font-semibold text-white">
              АВ
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span>Администратор</span>
          <span className="text-xs font-normal text-muted-foreground">
            owner@neobrain.site
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem>
          <UserIcon />
          Профиль
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive">
          <LogOutIcon />
          Выйти
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
