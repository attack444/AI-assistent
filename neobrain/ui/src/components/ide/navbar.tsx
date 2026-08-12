"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, PanelLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import { delay } from "@/lib/mock-data";

export function IdeNavbar({
  dockerUp,
  onToggleMobilePanel,
}: {
  dockerUp: boolean;
  onToggleMobilePanel?: () => void;
}) {
  const [deploying, setDeploying] = React.useState(false);

  const preview = async () => {
    if (deploying) return;
    setDeploying(true);
    try {
      await delay(1200);
      if (!dockerUp) {
        toast.error("Ошибка: Docker-контейнер недоступен");
        return;
      }
      toast.success("Сайт развёрнут для проверки");
      window.open("about:blank", "_blank", "noopener,noreferrer");
    } finally {
      setDeploying(false);
    }
  };

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-background px-3 md:px-4">
      {onToggleMobilePanel ? (
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          aria-label="Панели"
          onClick={onToggleMobilePanel}
        >
          <PanelLeft />
        </Button>
      ) : null}

      <Link href="/" className="min-w-0 shrink truncate text-sm font-semibold">
        NeoBrain <span className="text-muted-foreground font-normal">IDE</span>
      </Link>

      <div className="ml-auto flex items-center gap-2">
        <div
          className="hidden items-center gap-2 rounded-lg border border-border px-2.5 py-1 text-xs sm:flex"
          title={dockerUp ? "Контейнер запущен" : "Контейнер остановлен"}
        >
          <span
            className={cn(
              "size-2 rounded-full",
              dockerUp ? "bg-success" : "bg-destructive"
            )}
          />
          <span className="text-muted-foreground">Docker</span>
          <span className="font-medium">
            {dockerUp ? "Online" : "Offline"}
          </span>
        </div>

        <Button
          size="sm"
          loading={deploying}
          disabled={deploying}
          onClick={() => void preview()}
        >
          {!deploying ? <ExternalLink /> : null}
          <span className="hidden sm:inline">Развернуть сайт для проверки</span>
          <span className="sm:hidden">Preview</span>
        </Button>

        <ThemeToggle />
      </div>
    </header>
  );
}
