import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Gamepad2,
  Layers,
  Loader2,
  MonitorSmartphone,
  Palette,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { useBrand } from "@/components/brand-provider";
import { useAsyncAction } from "@/hooks/use-async-action";

const colorTokens = [
  { name: "background", label: "Background" },
  { name: "foreground", label: "Foreground" },
  { name: "primary", label: "Primary" },
  { name: "secondary", label: "Secondary" },
  { name: "muted", label: "Muted" },
  { name: "accent", label: "Accent" },
  { name: "success", label: "Success" },
  { name: "warning", label: "Warning" },
  { name: "destructive", label: "Destructive" },
];

function BrandSwitcher() {
  const { brand, setBrand } = useBrand();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          {brand === "neobrain" ? <Layers /> : <Gamepad2 />}
          {brand === "neobrain" ? "Neobrain" : "5mb2.ru"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => setBrand("neobrain")}>
          <Layers className="size-4" /> Neobrain (фиолетовый)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setBrand("5mb2")}>
          <Gamepad2 className="size-4" /> 5mb2.ru (игровой)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ToastPlayground() {
  const { run: submit, isPending } = useAsyncAction(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    toast.success("Новость успешно опубликована!");
  });

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={() => toast.success("Новость успешно опубликована!")}>
        Успех
      </Button>
      <Button variant="outline" size="sm" onClick={() => toast.error("Ошибка: файл не найден")}>
        Ошибка
      </Button>
      <Button variant="outline" size="sm" onClick={() => toast.info("Новая версия панели доступна")}>
        Инфо
      </Button>
      <Button size="sm" disabled={isPending} onClick={() => submit()}>
        {isPending && <Loader2 className="animate-spin" />}
        {isPending ? "Публикуем…" : "Опубликовать (с защитой от даблклика)"}
      </Button>
    </div>
  );
}

function SkeletonPlayground() {
  const [loading, setLoading] = useState(true);

  return (
    <div className="flex flex-col gap-3">
      <Button variant="outline" size="sm" className="self-start" onClick={() => setLoading((v) => !v)}>
        {loading ? "Показать данные" : "Показать скелетон"}
      </Button>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {loading ? (
          <>
            <Skeleton className="h-16 rounded-lg" />
            <Skeleton className="h-16 rounded-lg" />
            <Skeleton className="h-16 rounded-lg" />
          </>
        ) : (
          <>
            <Card className="p-3 text-sm">CPU: 42%</Card>
            <Card className="p-3 text-sm">RAM свободно: 63%</Card>
            <Card className="p-3 text-sm">Диск: 81%</Card>
          </>
        )}
      </div>
    </div>
  );
}

export function StyleGuidePage() {
  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-background/80 px-4 py-3 backdrop-blur-sm sm:px-6">
        <div className="flex items-center gap-2 font-semibold">
          <Palette className="size-5 text-primary" />
          NeoBrain UI Kit
        </div>
        <div className="flex items-center gap-2">
          <BrandSwitcher />
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-10 px-4 py-10 sm:px-6">
        <section className="flex flex-col gap-3">
          <Badge variant="outline" className="w-fit gap-1 border-primary/30 text-primary">
            <ShieldCheck className="size-3" /> Design system
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Единая тёмная/светлая тема для neobrain.site, 5mb2.ru и админки
          </h1>
          <p className="max-w-2xl text-muted-foreground">
            Tailwind CSS + shadcn/ui + lucide-react. Глубокий тёмный фон
            <code className="mx-1 rounded bg-muted px-1.5 py-0.5 font-mono text-xs">#09090b</code>
            в стиле Vercel/Linear, шрифт Inter, умеренные скругления (8px) и один акцентный
            цвет на бренд — переключите бренд выше, чтобы увидеть разницу.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button asChild>
              <Link to="/admin">
                Открыть хостинг-админку <ArrowRight />
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/ide">
                Открыть ИИ-IDE <MonitorSmartphone />
              </Link>
            </Button>
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-9">
          {colorTokens.map((token) => (
            <div key={token.name} className="flex flex-col gap-1.5">
              <div
                className="h-14 rounded-lg border"
                style={{ background: `var(--${token.name})` }}
              />
              <span className="text-xs text-muted-foreground">{token.label}</span>
            </div>
          ))}
        </section>

        <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Кнопки</CardTitle>
              <CardDescription>hover / disabled состояния</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button>Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="destructive">Destructive</Button>
              <Button disabled>
                <Loader2 className="animate-spin" /> Disabled
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Прогресс</CardTitle>
              <CardDescription>rounded-lg, умеренный радиус</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <Progress value={42} />
              <Progress value={63} />
              <Progress value={81} className="[&_[data-slot=progress-indicator]]:bg-warning" />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Тосты</CardTitle>
              <CardDescription>уведомления в углу экрана</CardDescription>
            </CardHeader>
            <CardContent>
              <ToastPlayground />
            </CardContent>
          </Card>
        </section>

        <section>
          <Card>
            <CardHeader>
              <CardTitle>Скелетоны</CardTitle>
              <CardDescription>
                Пока данные загружаются из БД — пульсирующие серые заглушки вместо прыгающего интерфейса.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <SkeletonPlayground />
            </CardContent>
          </Card>
        </section>
      </main>
    </div>
  );
}
