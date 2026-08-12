import { Link } from "react-router-dom";
import { ArrowRight, Gamepad2, LayoutDashboard, TerminalSquare } from "lucide-react";

import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function HomePage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="flex h-14 items-center justify-between border-b border-border px-4 sm:px-6">
        <span className="text-sm font-semibold">NeoBrain UI Kit</span>
        <ThemeToggle />
      </header>

      <main className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-20">
        <Badge variant="outline" className="mb-4">
          React · Tailwind CSS · shadcn/ui · lucide-react
        </Badge>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">
          Дизайн-система экосистемы{" "}
          <span className="text-brand-neobrain">NeoBrain</span> &{" "}
          <span className="text-brand-5mb2">5mb2.ru</span>
        </h1>
        <p className="mt-4 max-w-2xl text-base text-muted-foreground sm:text-lg">
          Минималистичная тёмная/светлая тема в стиле Vercel и Linear: глубокий
          фон, шрифт Inter, умеренные скругления (8px) и футуристичный
          фиолетово-неоновый акцент для SaaS, плюс драйвовый акцент для
          игровой студии.
        </p>

        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base text-foreground">
                <LayoutDashboard className="size-4 text-primary" />
                Хостинг-админка
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Мониторинг VPS, пользователи, управление 5mb2.ru, логи ИИ.
                Адаптивный сайдбар и карточки здоровья сервера.
              </p>
              <Button asChild>
                <Link to="/admin">
                  Открыть /admin <ArrowRight />
                </Link>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base text-foreground">
                <TerminalSquare className="size-4 text-primary" />
                AI IDE (neobrain.site)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Файловое дерево, редактор с подсветкой и вкладками, чат с
                ИИ-агентом с автопрокруткой сообщений.
              </p>
              <Button asChild variant="outline">
                <Link to="/ide">
                  Открыть /ide <ArrowRight />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>

        <div className="mt-10 flex items-center gap-2 text-sm text-muted-foreground">
          <Gamepad2 className="size-4 text-brand-5mb2" />
          Акцент 5mb2.ru используется точечно — в бейджах и элементах,
          относящихся к игровой студии.
        </div>
      </main>
    </div>
  );
}
