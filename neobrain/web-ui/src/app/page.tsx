import Link from "next/link";
import { ArrowRight, LayoutDashboard, Code2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";

export default function HomePage() {
  return (
    <div className="relative min-h-dvh overflow-hidden bg-background">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(99,102,241,0.18),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(244,63,94,0.12),_transparent_50%)]"
      />

      <header className="relative z-10 flex items-center justify-between px-5 py-4 sm:px-8">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
            NB
          </div>
          <span className="text-sm font-semibold tracking-tight">NeoBrain</span>
        </div>
        <ThemeToggle />
      </header>

      <main className="relative z-10 mx-auto flex max-w-3xl flex-col gap-8 px-5 pb-16 pt-16 sm:px-8 sm:pt-24">
        <div>
          <p className="text-sm font-medium text-primary">Экосистема UI</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">
            NeoBrain
          </h1>
          <p className="mt-4 max-w-xl text-base text-muted-foreground sm:text-lg">
            Хостинг-админка и ИИ-среда разработки для neobrain.site и 5mb2.ru —
            тёмная/светлая тема в стиле Vercel/Linear.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <Button asChild size="lg">
            <Link href="/admin">
              <LayoutDashboard className="h-4 w-4" />
              Главная админка
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/ide">
              <Code2 className="h-4 w-4" />
              ИИ-IDE
            </Link>
          </Button>
        </div>

        <div className="grid gap-4 text-sm text-muted-foreground sm:grid-cols-2">
          <p>
            Акцент NeoBrain — неоновый indigo. Акцент 5mb2 — игровой rose.
            Скругления 8px, Geist, скелетоны и тосты из коробки.
          </p>
          <p>
            Mobile-first: сайдбар → бургер, таблицы с overflow-x-auto, IDE на
            телефоне переключается панелями.
          </p>
        </div>
      </main>
    </div>
  );
}
