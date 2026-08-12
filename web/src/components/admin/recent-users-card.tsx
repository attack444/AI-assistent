"use client";

import Link from "next/link";
import { ArrowUpRightIcon } from "lucide-react";

import { PlanBadge, SubscriptionBadge } from "@/components/admin/user-badges";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { formatNumber, formatRelative } from "@/lib/format";
import type { User } from "@/lib/types";

const LIMIT = 6;

export function RecentUsersCard() {
  const { data, isLoading, error } = useApi<{ users: User[]; total: number }>(
    `/api/admin/users?limit=${LIMIT}`
  );

  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="border-b pb-4">
        <CardTitle>Последние регистрации</CardTitle>
        <CardDescription>
          Новые пользователи neobrain.site и статус их подписки
        </CardDescription>
        <CardAction>
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/users">
              Все
              <ArrowUpRightIcon data-icon="inline-end" />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent className="px-0">
        {error ? (
          <p className="px-4 py-8 text-center text-sm text-destructive">
            Не удалось загрузить пользователей: {error}
          </p>
        ) : (
          <Table className="min-w-[640px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Пользователь</TableHead>
                <TableHead>Тариф</TableHead>
                <TableHead>Подписка</TableHead>
                <TableHead className="text-right">Токены</TableHead>
                <TableHead className="pr-4 text-right">Регистрация</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading || !data
                ? Array.from({ length: LIMIT }, (_, index) => (
                    <RowSkeleton key={index} />
                  ))
                : data.users.map((user) => (
                    <TableRow key={user.id}>
                      <TableCell className="py-2.5 pl-4">
                        <div className="flex items-center gap-2.5">
                          <Avatar className="size-7">
                            <AvatarFallback className="bg-muted text-[11px] font-medium">
                              {initials(user.name)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">
                              {user.name}
                            </p>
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
                        {formatNumber(user.tokensSpent)}
                      </TableCell>
                      <TableCell className="pr-4 text-right text-xs text-muted-foreground">
                        {formatRelative(user.registeredAt)}
                      </TableCell>
                    </TableRow>
                  ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function RowSkeleton() {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell className="py-2.5 pl-4">
        <div className="flex items-center gap-2.5">
          <Skeleton className="size-7 rounded-full" />
          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-3 w-44" />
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
        <Skeleton className="ml-auto h-3.5 w-14" />
      </TableCell>
      <TableCell className="pr-4">
        <Skeleton className="ml-auto h-3.5 w-20" />
      </TableCell>
    </TableRow>
  );
}

export function initials(name: string) {
  return name
    .split(" ")
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}
