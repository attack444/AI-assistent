import { Link } from "react-router-dom";
import { Brain, Code2, LayoutDashboard } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

export function HomePage() {
  return (
    <div className="ambient-bg flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between border-b border-border px-4 md:px-8">
        <div className="flex items-center gap-2">
          <Brain className="size-5 text-primary" />
          <span className="text-sm font-semibold tracking-tight">NeoBrain</span>
        </div>
        <ThemeToggle />
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-16">
        <p className="text-sm font-medium text-primary">Экосистема UI</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight md:text-4xl">
          Admin & AI IDE
        </h1>
        <p className="mt-3 max-w-xl text-muted-foreground">
          Интерфейсы хостинг-админки и среды разработки на React, Tailwind CSS и
          компонентах в стиле shadcn/ui. Тёмная и светлая тема в духе Vercel / Linear.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/admin" className={cn(buttonVariants())}>
            <LayoutDashboard className="size-4" />
            Хостинг-админка
          </Link>
          <Link to="/ide" className={cn(buttonVariants({ variant: "outline" }))}>
            <Code2 className="size-4" />
            IDE NeoBrain
          </Link>
        </div>
      </main>
    </div>
  );
}
