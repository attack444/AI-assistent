import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Box, Brain, Loader2, Rocket } from "lucide-react";

import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAsyncAction } from "@/hooks/use-async-action";
import { cn } from "@/lib/utils";

export function IdeNavbar() {
  const [dockerStatus, setDockerStatus] = useState<"running" | "stopped">(
    "running",
  );

  // Защита от двойного клика: пока идёт деплой превью — кнопка disabled + спиннер
  const { run: handleDeploy, isPending } = useAsyncAction(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1800));
    setDockerStatus("running");
    toast.success("Сайт развёрнут для проверки", {
      description: "Docker-контейнер запущен: preview-neobrain-web-a13f",
    });
  });

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-2">
        <Link
          to="/"
          className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-accent"
        >
          <div className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Brain className="size-4" />
          </div>
          <span className="hidden text-sm font-semibold sm:inline">
            NeoBrain IDE
          </span>
        </Link>
        <Badge
          variant="outline"
          className="hidden items-center gap-1 sm:inline-flex"
        >
          <Box className="size-3" />
          neobrain-web
        </Badge>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() =>
            setDockerStatus((s) => (s === "running" ? "stopped" : "running"))
          }
          title="Статус Docker-контейнера (нажмите, чтобы переключить для демо)"
          className="flex items-center gap-1.5 rounded-full border border-border px-2 py-1 text-xs font-medium sm:px-2.5"
        >
          <span
            className={cn(
              "size-2 rounded-full",
              dockerStatus === "running"
                ? "bg-success animate-pulse"
                : "bg-destructive",
            )}
          />
          <span className="hidden sm:inline">
            Docker: {dockerStatus === "running" ? "работает" : "остановлен"}
          </span>
        </button>

        <ThemeToggle />

        <Button onClick={() => handleDeploy()} disabled={isPending} size="sm">
          {isPending ? (
            <Loader2 className="animate-spin" />
          ) : (
            <Rocket />
          )}
          <span className="hidden sm:inline">Развернуть сайт для проверки</span>
          <span className="sm:hidden">Развернуть</span>
        </Button>
      </div>
    </header>
  );
}
