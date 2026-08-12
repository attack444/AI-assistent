"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAsyncAction } from "@/hooks/use-async-action";

const TITLES: Record<string, { title: string; description: string }> = {
  "/admin/users": {
    title: "Пользователи Neobrain",
    description: "Аккаунты SaaS, тарифы и квоты токенов",
  },
  "/admin/5mb2": {
    title: "Управление 5mb2.ru",
    description: "Релизы, новости и контент игровой студии",
  },
  "/admin/ai-logs": {
    title: "Логи ИИ",
    description: "Запросы к моделям, стоимость и кэш-хиты",
  },
  "/admin/settings": {
    title: "Настройки",
    description: "Домены, Docker, SSO и интеграции",
  },
};

export default function AdminSectionPage() {
  const pathname = usePathname();
  const meta = TITLES[pathname] ?? {
    title: "Раздел",
    description: "Скоро здесь будет полный интерфейс",
  };

  const { run, pending } = useAsyncAction(async () => {
    await new Promise((r) => setTimeout(r, 700));
    if (pathname.includes("5mb2")) {
      toast.success("Новость успешно опубликована!");
    } else {
      toast.success("Настройки сохранены");
    }
  });

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{meta.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{meta.description}</p>
      </div>

      <div className="rounded-lg border border-border p-5">
        <p className="text-sm text-muted-foreground">
          Каркас раздела готов. Действия уже с защитой от двойного клика и
          тостами.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button loading={pending} disabled={pending} onClick={() => void run()}>
            {pathname.includes("5mb2") ? "Опубликовать новость" : "Сохранить"}
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin">К мониторингу</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
