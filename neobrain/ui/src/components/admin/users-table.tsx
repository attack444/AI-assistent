"use client";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { SubscriptionStatus, UserRow } from "@/lib/mock-data";

function statusBadge(status: SubscriptionStatus) {
  switch (status) {
    case "active":
      return <Badge variant="success">Активна</Badge>;
    case "trial":
      return <Badge variant="warning">Триал</Badge>;
    case "expired":
      return <Badge variant="destructive">Истекла</Badge>;
    default:
      return <Badge variant="secondary">Нет</Badge>;
  }
}

export function UsersTableSkeleton() {
  return (
    <div className="rounded-lg border border-border">
      <div className="border-b border-border p-4">
        <Skeleton className="h-5 w-56" />
      </div>
      <div className="space-y-3 p-4">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function UsersTable({ users }: { users: UserRow[] }) {
  return (
    <div className="rounded-lg border border-border">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            Последние пользователи
          </h2>
          <p className="text-xs text-muted-foreground">
            Регистрации и статус подписки
          </p>
        </div>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Имя</TableHead>
            <TableHead>Email</TableHead>
            <TableHead>Регистрация</TableHead>
            <TableHead>Тариф</TableHead>
            <TableHead>Подписка</TableHead>
            <TableHead>Источник</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.map((user) => (
            <TableRow key={user.id}>
              <TableCell className="font-medium text-foreground">
                {user.name}
              </TableCell>
              <TableCell className="text-muted-foreground">{user.email}</TableCell>
              <TableCell className="text-muted-foreground">
                {user.registeredAt}
              </TableCell>
              <TableCell>{user.plan}</TableCell>
              <TableCell>{statusBadge(user.status)}</TableCell>
              <TableCell>
                {user.source === "5mb2" ? (
                  <Badge variant="brand5mb2">5mb2.ru</Badge>
                ) : (
                  <Badge variant="secondary">Neobrain</Badge>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
