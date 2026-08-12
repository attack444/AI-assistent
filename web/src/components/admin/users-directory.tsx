"use client";

import { useMemo, useState } from "react";
import { MoreHorizontalIcon, SearchIcon, UsersIcon } from "lucide-react";
import { toast } from "sonner";

import { initials } from "@/components/admin/recent-users-card";
import { PlanBadge, SubscriptionBadge } from "@/components/admin/user-badges";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useApi } from "@/hooks/use-api";
import { useAsyncAction } from "@/hooks/use-async-action";
import { formatDate, formatNumber } from "@/lib/format";
import { SUBSCRIPTION_TONES } from "@/lib/labels";
import type { SubscriptionStatus, User } from "@/lib/types";

const STATUS_FILTERS: Array<{ value: SubscriptionStatus | "all"; label: string }> = [
  { value: "all", label: "Все статусы" },
  { value: "active", label: "Активные" },
  { value: "trial", label: "Пробный период" },
  { value: "past_due", label: "Просроченные" },
  { value: "canceled", label: "Отменённые" },
];

export function UsersDirectory() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<SubscriptionStatus | "all">("all");

  const { data, isLoading, error, reload, mutate } = useApi<{
    users: User[];
    total: number;
  }>("/api/admin/users");

  // Filtering happens client-side so typing never re-triggers the skeletons.
  const visible = useMemo(() => {
    if (!data) return [];
    const needle = query.trim().toLowerCase();
    return data.users.filter((user) => {
      const matchesQuery =
        !needle ||
        user.name.toLowerCase().includes(needle) ||
        user.email.toLowerCase().includes(needle);
      const matchesStatus = status === "all" || user.status === status;
      return matchesQuery && matchesStatus;
    });
  }, [data, query, status]);

  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="border-b pb-4">
        <CardTitle>Пользователи Neobrain</CardTitle>
        <CardDescription>
          {isLoading || !data
            ? "Загружаем список…"
            : `${formatNumber(data.total)} аккаунтов · показано ${formatNumber(visible.length)}`}
        </CardDescription>
      </CardHeader>

      <div className="flex flex-col gap-2 border-b p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск по имени или e-mail"
            className="pl-8"
            aria-label="Поиск пользователей"
          />
        </div>
        <Select
          value={status}
          onValueChange={(value) => setStatus(value as SubscriptionStatus | "all")}
        >
          <SelectTrigger className="w-full sm:w-52" aria-label="Фильтр по статусу">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((filter) => (
              <SelectItem key={filter.value} value={filter.value}>
                {filter.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <CardContent className="px-0">
        {error ? (
          <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <p className="text-sm text-destructive">
              Не удалось загрузить пользователей: {error}
            </p>
            <Button variant="outline" size="sm" onClick={() => reload()}>
              Повторить
            </Button>
          </div>
        ) : (
          <Table className="min-w-[820px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Пользователь</TableHead>
                <TableHead>Тариф</TableHead>
                <TableHead>Подписка</TableHead>
                <TableHead className="text-right">Проекты</TableHead>
                <TableHead className="text-right">Токены</TableHead>
                <TableHead className="text-right">Регистрация</TableHead>
                <TableHead className="w-12 pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading || !data ? (
                Array.from({ length: 8 }, (_, index) => <RowSkeleton key={index} />)
              ) : visible.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={7} className="py-14">
                    <div className="flex flex-col items-center gap-2 text-center">
                      <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
                        <UsersIcon className="size-5" />
                      </span>
                      <p className="text-sm font-medium">Ничего не найдено</p>
                      <p className="text-xs text-muted-foreground">
                        Измените поисковый запрос или сбросьте фильтр статуса.
                      </p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                visible.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell className="py-2.5 pl-4">
                      <div className="flex items-center gap-2.5">
                        <Avatar className="size-7">
                          <AvatarFallback className="bg-muted text-[11px] font-medium">
                            {initials(user.name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{user.name}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {user.email}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <PlanBadge plan={user.plan} />
                    </TableCell>
                    <TableCell>
                      <SubscriptionBadge status={user.status} />
                    </TableCell>
                    <TableCell className="text-right text-sm tabular-nums">
                      {user.projects}
                    </TableCell>
                    <TableCell className="text-right text-sm tabular-nums">
                      {formatNumber(user.tokensSpent)}
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">
                      {formatDate(user.registeredAt)}
                    </TableCell>
                    <TableCell className="pr-4">
                      <UserRowActions
                        user={user}
                        onUpdated={(updated) =>
                          mutate((current) =>
                            current
                              ? {
                                  ...current,
                                  users: current.users.map((item) =>
                                    item.id === updated.id ? updated : item
                                  ),
                                }
                              : current
                          )
                        }
                      />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function UserRowActions({
  user,
  onUpdated,
}: {
  user: User;
  onUpdated: (user: User) => void;
}) {
  const { run, isPending } = useAsyncAction(
    async (next: SubscriptionStatus) => {
      const response = await fetch(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });

      const payload = (await response.json()) as { user?: User; message?: string };
      if (!response.ok || !payload.user) {
        throw new Error(payload.message ?? "Не удалось обновить подписку");
      }

      onUpdated(payload.user);
      return payload.user;
    },
    {
      pending: `Обновляем подписку ${user.name}…`,
      success: (updated) =>
        `Подписка обновлена: ${SUBSCRIPTION_TONES[updated.status].label}`,
      error: (cause) =>
        `Ошибка: ${cause instanceof Error ? cause.message : "не удалось сохранить"}`,
    }
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={isPending}
          aria-label={`Действия для ${user.name}`}
        >
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>Статус подписки</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {(["active", "trial", "past_due"] as const).map((next) => (
          <DropdownMenuItem
            key={next}
            disabled={isPending || user.status === next}
            onSelect={() => void run(next)}
          >
            {SUBSCRIPTION_TONES[next].label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={isPending || user.status === "canceled"}
          onSelect={() => void run("canceled")}
        >
          Отменить подписку
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            void navigator.clipboard?.writeText(user.email);
            toast.success("E-mail скопирован в буфер обмена");
          }}
        >
          Скопировать e-mail
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RowSkeleton() {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell className="py-2.5 pl-4">
        <div className="flex items-center gap-2.5">
          <Skeleton className="size-7 rounded-full" />
          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-36" />
            <Skeleton className="h-3 w-48" />
          </div>
        </div>
      </TableCell>
      <TableCell>
        <Skeleton className="h-5 w-16 rounded-full" />
      </TableCell>
      <TableCell>
        <Skeleton className="h-5 w-24 rounded-full" />
      </TableCell>
      <TableCell>
        <Skeleton className="ml-auto h-3.5 w-8" />
      </TableCell>
      <TableCell>
        <Skeleton className="ml-auto h-3.5 w-16" />
      </TableCell>
      <TableCell>
        <Skeleton className="ml-auto h-3.5 w-24" />
      </TableCell>
      <TableCell className="pr-4">
        <Skeleton className="ml-auto size-7 rounded-lg" />
      </TableCell>
    </TableRow>
  );
}
