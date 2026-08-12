import Link from "next/link";
import { ArrowRight, BrainCircuit, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";

export default function HomePage() {
  return (
    <div className="relative min-h-dvh overflow-hidden bg-background">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(99,102,241,0.18),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(249,115,22,0.08),_transparent_45%)]"
      />
      <header className="relative z-10 flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <BrainCircuit className="size-5 text-primary" />
          NeoBrain
        </div>
        <ThemeToggle />
      </header>

      <main className="relative z-10 mx-auto flex max-w-3xl flex-col gap-8 px-6 pb-16 pt-10 md:pt-20">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Экосистема интерфейсов</p>
          <h1 className="text-4xl font-semibold tracking-tight md:text-5xl">
            NeoBrain
          </h1>
          <p className="max-w-xl text-base text-muted-foreground md:text-lg">
            Общая UI-база для neobrain.site, 5mb2.ru и главной хостинг-админки:
            тёмная/светлая тема в стиле Vercel/Linear, React + Tailwind +
            shadcn/ui.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <Button asChild size="lg">
            <Link href="/admin">
              <Server />
              Хостинг-Админка
              <ArrowRight />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/ide">
              <BrainCircuit />
              ИИ IDE
              <ArrowRight />
            </Link>
          </Button>
        </div>
      </main>
    </div>
  );
}
