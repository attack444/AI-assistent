"use client";

import * as React from "react";
import { ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAsyncAction } from "@/hooks/use-async-action";
import { fetchDockerStatus } from "@/lib/api";
import { cn } from "@/lib/utils";

export function IdeNavbar() {
  const [dockerOnline, setDockerOnline] = React.useState(false);
  const [statusLoaded, setStatusLoaded] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await fetchDockerStatus();
        if (!cancelled) setDockerOnline(Boolean(s.online));
      } catch {
        // Без admin-сессии /api/admin/docker недоступен — считаем offline.
        if (!cancelled) setDockerOnline(false);
      } finally {
        if (!cancelled) setStatusLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const { run: preview, pending } = useAsyncAction(async () => {
    await new Promise((r) => setTimeout(r, 500));
    if (!dockerOnline) {
      toast.error("Ошибка: Docker-контейнер недоступен");
      return;
    }
    toast.success("Сайт развёрнут для проверки");
    window.open("/ide/preview", "_blank", "noopener,noreferrer");
  });

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-background px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-[10px] font-bold text-primary-foreground">
          NB
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight">
            NeoBrain IDE
          </p>
        </div>
      </div>

      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <div
          className="flex items-center gap-2 rounded-lg border border-border px-2.5 py-1 text-xs"
          title={dockerOnline ? "Контейнер запущен" : "Контейнер остановлен"}
        >
          <span
            className={cn(
              "h-2 w-2 rounded-full",
              !statusLoaded
                ? "bg-muted-foreground animate-pulse"
                : dockerOnline
                  ? "bg-success"
                  : "bg-destructive"
            )}
            aria-hidden
          />
          <span className="hidden text-muted-foreground sm:inline">Docker</span>
          <span className="font-medium">
            {!statusLoaded ? "…" : dockerOnline ? "Online" : "Offline"}
          </span>
        </div>

        <Button
          size="sm"
          loading={pending}
          disabled={pending}
          onClick={() => void preview()}
          className="hidden sm:inline-flex"
        >
          <ExternalLink className="h-4 w-4" />
          Развернуть сайт для проверки
        </Button>
        <Button
          size="icon"
          variant="outline"
          loading={pending}
          disabled={pending}
          onClick={() => void preview()}
          className="sm:hidden"
          aria-label="Развернуть сайт для проверки"
        >
          {!pending ? <ExternalLink className="h-4 w-4" /> : null}
        </Button>

        <ThemeToggle />
      </div>
    </header>
  );
}
