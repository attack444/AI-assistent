import Link from "next/link";
import {
  ArrowRightIcon,
  BrainIcon,
  Gamepad2Icon,
  LayoutDashboardIcon,
  PaletteIcon,
  ServerIcon,
  SparklesIcon,
  TerminalIcon,
  type LucideIcon,
} from "lucide-react";

import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface Destination {
  href: string;
  title: string;
  description: string;
  icon: LucideIcon;
  cta: string;
  brand?: "neobrain" | "fivemb2";
  external?: boolean;
}

const DESTINATIONS: Destination[] = [
  {
    href: "/admin",
    title: "Хостинг-админка",
    description:
      "Мониторинг VPS, пользователи Neobrain, управление 5mb2.ru, логи ИИ и настройки — в одном сайдбаре.",
    icon: LayoutDashboardIcon,
    cta: "Открыть админку",
  },
  {
    href: "/ide",
    title: "ИИ-среда разработки",
    description:
      "Три колонки: файловое дерево, редактор с вкладками и чат с агентом. Деплой превью в один клик.",
    icon: TerminalIcon,
    cta: "Открыть IDE",
  },
  {
    href: "/admin/5mb2",
    title: "Студия игр 5mb2.ru",
    description:
      "Анонсы, релизы и патчи с публикацией в ленту. Секция переключает акцент на неоновую палитру студии.",
    icon: Gamepad2Icon,
    cta: "Открыть раздел",
    brand: "fivemb2",
  },
];

const PRINCIPLES: Array<{ icon: LucideIcon; title: string; text: string }> = [
  {
    icon: PaletteIcon,
    title: "Тёмная и светлая тема",
    text: "Фон #09090b или чистый белый, шрифт Geist, скругления 8px — строгий интерфейс без визуального шума.",
  },
  {
    icon: SparklesIcon,
    title: "Скелетоны вместо прыжков",
    text: "Пока данные едут из базы, каждый блок показывает пульсирующую заглушку своей формы и размера.",
  },
  {
    icon: ServerIcon,
    title: "Защита от двойного клика",
    text: "Кнопки отправки блокируются и показывают спиннер, а результат приходит тостом в углу экрана.",
  },
];

export default function HomePage() {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur-md supports-backdrop-filter:bg-background/60 md:px-6">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-gradient text-white">
          <BrainIcon className="size-4.5" />
        </span>
        <span className="text-sm font-semibold tracking-tight">NeoBrain</span>
        <div className="ml-auto flex items-center gap-1.5">
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
            <Link href="/ide">IDE</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/admin">Админка</Link>
          </Button>
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1">
        <section className="bg-dot-grid border-b">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 text-center md:px-6 md:py-24">
            <Badge variant="outline" className="mb-5 gap-1.5">
              <SparklesIcon className="size-3" />
              React · Tailwind CSS · shadcn/ui · Lucide
            </Badge>
            <h1 className="text-balance font-heading text-4xl font-semibold tracking-tight md:text-5xl">
              Интерфейс экосистемы{" "}
              <span className="text-brand-gradient">NeoBrain</span>
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-balance text-base text-muted-foreground md:text-lg">
              Общая тема оформления для neobrain.site, 5mb2.ru и главной
              хостинг-админки: тёмный и светлый режим, единые токены цвета и
              радиусов, адаптивность начиная с 390 px.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
              <Button asChild size="lg">
                <Link href="/admin">
                  <LayoutDashboardIcon data-icon="inline-start" />
                  Хостинг-админка
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/ide">
                  <TerminalIcon data-icon="inline-start" />
                  ИИ-среда разработки
                </Link>
              </Button>
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-10 md:px-6 md:py-14">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {DESTINATIONS.map((destination) => (
              <Card
                key={destination.href}
                data-brand={destination.brand}
                className="group/dest transition-shadow hover:ring-primary/30"
              >
                <CardContent className="flex h-full flex-col gap-3">
                  <span className="grid size-10 place-items-center rounded-lg bg-brand-gradient text-white">
                    <destination.icon className="size-5" />
                  </span>
                  <h2 className="font-heading text-base font-medium">
                    {destination.title}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {destination.description}
                  </p>
                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className="mt-auto self-start"
                  >
                    <Link href={destination.href}>
                      {destination.cta}
                      <ArrowRightIcon data-icon="inline-end" />
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        <section className="border-t bg-muted/30">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-6 px-4 py-10 md:grid-cols-3 md:px-6 md:py-14">
            {PRINCIPLES.map((principle) => (
              <div key={principle.title} className="flex gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <principle.icon className="size-4.5" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-heading text-sm font-medium">
                    {principle.title}
                  </h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {principle.text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t px-4 py-6 text-center text-xs text-muted-foreground md:px-6">
        NeoBrain · neobrain.site · 5mb2.ru — единая панель на одном VPS
      </footer>
    </div>
  );
}
