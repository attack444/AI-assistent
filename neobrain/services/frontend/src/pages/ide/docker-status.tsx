import { useEffect, useState } from "react";
import { Container } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type DockerState = "checking" | "running" | "stopped";

const stateMeta: Record<DockerState, { label: string; dot: string }> = {
  checking: { label: "Проверка контейнера…", dot: "bg-muted-foreground" },
  running: { label: "Docker-контейнер запущен", dot: "bg-success" },
  stopped: { label: "Docker-контейнер не отвечает", dot: "bg-destructive" },
};

/**
 * Индикатор статуса Docker-контейнера (зелёный/красный). Кликните, чтобы
 * переключить состояние вручную — полезно для демонстрации обеих ошибок.
 */
export function DockerStatus() {
  const [state, setState] = useState<DockerState>("checking");

  useEffect(() => {
    const timeout = setTimeout(() => setState("running"), 1100);
    return () => clearTimeout(timeout);
  }, []);

  const meta = stateMeta[state];

  if (state === "checking") {
    return (
      <div className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5">
        <Skeleton className="size-2 rounded-full" />
        <Skeleton className="h-3 w-20" />
      </div>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => setState((s) => (s === "running" ? "stopped" : "running"))}
          className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted"
        >
          <Container className="size-3.5" />
          <span
            className={cn("size-2 rounded-full animate-pulse-dot", meta.dot)}
            aria-hidden
          />
          <span className="hidden sm:inline">{meta.label}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent>{meta.label} · нажмите для демо-переключения</TooltipContent>
    </Tooltip>
  );
}
