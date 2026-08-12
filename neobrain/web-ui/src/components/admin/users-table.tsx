"use client";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { AdminUser, SubscriptionStatus } from "@/lib/mock-data";

const STATUS_MAP: Record<
  SubscriptionStatus,
  { label: string; variant: "success" | "warning" | "destructive" | "secondary" }
> = {
  active: { label: "Активна", variant: "success" },
  trial: { label: "Триал", variant: "warning" },
  expired: { label: "Истекла", variant: "destructive" },
  none: { label: "Нет", variant: "secondary" },
};

function formatDate(iso: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function UsersTableSkeleton() {
  return (
    <div className="rounded-lg border border-border">
      <div className="border-b border-border px-4 py-3">
        <Skeleton className="h-5 w-56" />
      </div>
      <div className="space-y-3 p-4">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-4">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function UsersTable({ users }: { users: AdminUser[] }) {
  return (
    <div className="rounded-lg border border-border">
      <div className="flex flex-col gap-1 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold">Последние пользователи</h2>
          <p className="text-xs text-muted-foreground">
            Регистрации и статус подписки
          </p>
        </div>
      </div>

      {/* Mobile-first: horizontal scroll for table overflow */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Пользователь</th>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Продукт</th>
              <th className="px-4 py-3 font-medium">Регистрация</th>
              <th className="px-4 py-3 font-medium">Подписка</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const status = STATUS_MAP[user.subscription];
              return (
                <tr
                  key={user.id}
                  className="border-t border-border transition-colors hover:bg-muted/30"
                >
                  <td className="px-4 py-3 font-medium">{user.name}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {user.email}
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={
                        user.product === "5mb2" ? "brand5mb2" : "default"
                      }
                    >
                      {user.product === "5mb2" ? "5mb2.ru" : "Neobrain"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground tabular-nums">
                    {formatDate(user.registeredAt)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={status.variant}>{status.label}</Badge>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
