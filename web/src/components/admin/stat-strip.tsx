"use client";

import {
  CoinsIcon,
  Gamepad2Icon,
  UsersIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useApi } from "@/hooks/use-api";
import { formatNumber, formatRub } from "@/lib/format";
import type { AiLogEntry, User } from "@/lib/types";

interface Stat {
  label: string;
  value: string;
  delta: string;
  icon: LucideIcon;
}

export function StatStrip() {
  const users = useApi<{ users: User[]; total: number }>("/api/admin/users");
  const logs = useApi<{ entries: AiLogEntry[] }>("/api/admin/logs");

  const isLoading = users.isLoading || logs.isLoading;

  const stats: Stat[] | null =
    users.data && logs.data
      ? [
          {
            label: "Всего пользователей",
            value: formatNumber(users.data.total),
            delta: `+${users.data.users.filter(isFresh).length} за сутки`,
            icon: UsersIcon,
          },
          {
            label: "Активных подписок",
            value: formatNumber(
              users.data.users.filter((user) => user.status === "active").length
            ),
            delta: `${users.data.users.filter((user) => user.status === "trial").length} в триале`,
            icon: ZapIcon,
          },
          {
            label: "Расход на модели",
            value: formatRub(
              logs.data.entries.reduce((sum, entry) => sum + entry.costRub, 0)
            ),
            delta: `${formatNumber(logs.data.entries.reduce((sum, entry) => sum + entry.tokens, 0))} токенов`,
            icon: CoinsIcon,
          },
          {
            label: "Проектов на VPS",
            value: formatNumber(
              users.data.users.reduce((sum, user) => sum + user.projects, 0)
            ),
            delta: "5mb2.ru · neobrain.site",
            icon: Gamepad2Icon,
          },
        ]
      : null;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {isLoading || !stats
        ? Array.from({ length: 4 }, (_, index) => (
            <Card key={index} size="sm">
              <CardContent className="space-y-2">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-6 w-20" />
                <Skeleton className="h-3 w-24" />
              </CardContent>
            </Card>
          ))
        : stats.map((stat) => (
            <Card key={stat.label} size="sm">
              <CardContent className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-xs text-muted-foreground">
                    {stat.label}
                  </p>
                  <p className="mt-1 text-xl font-semibold tabular-nums">
                    {stat.value}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {stat.delta}
                  </p>
                </div>
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <stat.icon className="size-4" />
                </span>
              </CardContent>
            </Card>
          ))}
    </div>
  );
}

function isFresh(user: User) {
  return Date.now() - Date.parse(user.registeredAt) < 24 * 3_600_000;
}
