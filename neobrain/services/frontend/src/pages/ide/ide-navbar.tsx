import { Link } from "react-router-dom";
import { BrainCircuit, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAsyncAction } from "@/hooks/use-async-action";
import { DockerStatus } from "@/pages/ide/docker-status";

export function IdeNavbar() {
  const { run: deploy, isPending } = useAsyncAction(async () => {
    const promise = new Promise((resolve) => setTimeout(resolve, 1800));
    toast.promise(promise, {
      loading: "Разворачиваем сайт для проверки…",
      success: "Сайт развёрнут — открываем предпросмотр",
      error: "Ошибка: не удалось развернуть сайт",
    });
    await promise;
  });

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background px-3 sm:px-4">
      <Link to="/" className="flex items-center gap-2 font-semibold">
        <div className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <BrainCircuit className="size-4" />
        </div>
        <span className="hidden sm:inline">NeoBrain IDE</span>
      </Link>

      <div className="ml-auto flex items-center gap-2">
        <DockerStatus />
        {/* disabled + спиннер на время деплоя — защита от повторного клика. */}
        <Button size="sm" disabled={isPending} onClick={() => deploy()}>
          {isPending ? <Loader2 className="animate-spin" /> : <ExternalLink />}
          <span className="hidden sm:inline">
            {isPending ? "Разворачиваем…" : "Развернуть сайт для проверки"}
          </span>
          <span className="sm:hidden">{isPending ? "Развёртка…" : "Развернуть"}</span>
        </Button>
        <ThemeToggle />
      </div>
    </header>
  );
}
