"use client";

import { useState, type FormEvent } from "react";
import { SaveIcon } from "lucide-react";

import { ActionButton } from "@/components/action-button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useAsyncAction } from "@/hooks/use-async-action";

interface Settings {
  hostname: string;
  alertEmail: string;
  cpuThreshold: string;
  defaultModel: string;
  emailAlerts: boolean;
  telegramAlerts: boolean;
  autoDeploy: boolean;
}

const INITIAL: Settings = {
  hostname: "vps-neobrain-01",
  alertEmail: "owner@neobrain.site",
  cpuThreshold: "85",
  defaultModel: "deepseek-chat",
  emailAlerts: true,
  telegramAlerts: false,
  autoDeploy: true,
};

export function SettingsForm() {
  const [settings, setSettings] = useState<Settings>(INITIAL);

  const { run, isPending } = useAsyncAction(
    async (payload: Settings) => {
      const response = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = (await response.json()) as { message?: string };
      if (!response.ok) {
        throw new Error(body.message ?? "Не удалось сохранить настройки");
      }
      return body;
    },
    {
      pending: "Сохраняем настройки…",
      success: "Настройки сохранены",
      error: (cause) =>
        `Ошибка: ${cause instanceof Error ? cause.message : "сохранение не удалось"}`,
    }
  );

  function update<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void run(settings);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <Card className="gap-0 pb-0">
        <CardHeader className="border-b pb-4">
          <CardTitle>Сервер</CardTitle>
          <CardDescription>
            Идентификация VPS и порог, после которого приходит алерт
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 py-4 sm:grid-cols-2">
          <Field
            id="hostname"
            label="Имя хоста"
            hint="Отображается в шапке и в письмах с алертами"
          >
            <Input
              id="hostname"
              value={settings.hostname}
              onChange={(event) => update("hostname", event.target.value)}
            />
          </Field>

          <Field
            id="cpuThreshold"
            label="Порог загрузки CPU, %"
            hint="Выше этого значения карточка становится красной"
          >
            <Input
              id="cpuThreshold"
              type="number"
              min={10}
              max={100}
              value={settings.cpuThreshold}
              onChange={(event) => update("cpuThreshold", event.target.value)}
            />
          </Field>
        </CardContent>
        <CardFooter className="justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            Изменения применяются к обоим сайтам экосистемы.
          </p>
          <ActionButton
            type="submit"
            isPending={isPending}
            pendingLabel="Сохраняем…"
          >
            <SaveIcon data-icon="inline-start" />
            Сохранить
          </ActionButton>
        </CardFooter>
      </Card>

      <Card className="gap-0 pb-0">
        <CardHeader className="border-b pb-4">
          <CardTitle>ИИ и уведомления</CardTitle>
          <CardDescription>
            Модель по умолчанию и каналы, куда уходят инциденты
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 py-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="defaultModel"
              label="Модель по умолчанию"
              hint="Используется, пока клиент не выбрал другую"
            >
              <Select
                value={settings.defaultModel}
                onValueChange={(value) => update("defaultModel", value)}
              >
                <SelectTrigger id="defaultModel" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="deepseek-chat">
                    deepseek-chat — дешёвая
                  </SelectItem>
                  <SelectItem value="claude-sonnet">
                    claude-sonnet — мощная
                  </SelectItem>
                  <SelectItem value="mock-local">mock-local — без ключей</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            <Field
              id="alertEmail"
              label="E-mail для алертов"
              hint="Инциденты и превышение лимитов"
            >
              <Input
                id="alertEmail"
                type="email"
                value={settings.alertEmail}
                onChange={(event) => update("alertEmail", event.target.value)}
              />
            </Field>
          </div>

          <div className="flex flex-col gap-1">
            <ToggleRow
              id="emailAlerts"
              label="Письма об инцидентах"
              hint="Падение контейнера, диск заполнен, ошибки моделей"
              checked={settings.emailAlerts}
              onCheckedChange={(value) => update("emailAlerts", value)}
            />
            <ToggleRow
              id="telegramAlerts"
              label="Дублировать в Telegram"
              hint="Бот пишет в приватный канал владельца"
              checked={settings.telegramAlerts}
              onCheckedChange={(value) => update("telegramAlerts", value)}
            />
            <ToggleRow
              id="autoDeploy"
              label="Автодеплой из main"
              hint="Пуш в main разворачивает контейнер на VPS"
              checked={settings.autoDeploy}
              onCheckedChange={(value) => update("autoDeploy", value)}
            />
          </div>
        </CardContent>
        <CardFooter className="justify-end">
          <ActionButton
            type="submit"
            isPending={isPending}
            pendingLabel="Сохраняем…"
          >
            <SaveIcon data-icon="inline-start" />
            Сохранить
          </ActionButton>
        </CardFooter>
      </Card>
    </form>
  );
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function ToggleRow({
  id,
  label,
  hint,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onCheckedChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}
