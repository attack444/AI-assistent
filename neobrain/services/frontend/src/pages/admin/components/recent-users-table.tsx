import { useState } from "react";
import { Loader2, MoreHorizontal, ShieldOff, UserCheck } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAsyncAction } from "@/hooks/use-async-action";
import { cn } from "@/lib/utils";
import {
  formatRelativeTime,
  subscriptionStatusMeta,
  type RecentUser,
} from "@/data/mock-admin";

const siteLabel: Record<RecentUser["site"], string> = {
  neobrain: "Neobrain",
  "5mb2": "5mb2.ru",
};

function RowAction({ user }: { user: RecentUser }) {
  const [action, setAction] = useState<"block" | "verify" | null>(null);

  const { run: runBlock, isPending: isBlocking } = useAsyncAction(async () => {
    setAction("block");
    await new Promise((resolve) => setTimeout(resolve, 900));
    toast.success(`Доступ пользователю ${user.name} ограничен`);
    setAction(null);
  });

  const { run: runVerify, isPending: isVerifying } = useAsyncAction(async () => {
    setAction("verify");
    await new Promise((resolve) => setTimeout(resolve, 900));
    toast.success(`Подписка ${user.name} подтверждена`);
    setAction(null);
  });

  const isPending = isBlocking || isVerifying;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* disabled во время запроса — защита от повторного клика (двойной отправки). */}
        <Button variant="ghost" size="icon-sm" disabled={isPending} aria-label="Действия">
          {isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <MoreHorizontal className="size-4" />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem disabled={isPending} onClick={() => runVerify()}>
          {action === "verify" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <UserCheck className="size-4" />
          )}
          Подтвердить подписку
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          disabled={isPending}
          onClick={() => runBlock()}
        >
          {action === "block" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ShieldOff className="size-4" />
          )}
          Ограничить доступ
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RecentUsersTableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="overflow-x-auto thin-scrollbar">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Пользователь</TableHead>
            <TableHead>Сайт</TableHead>
            <TableHead>Тариф</TableHead>
            <TableHead>Статус подписки</TableHead>
            <TableHead>Регистрация</TableHead>
            <TableHead className="w-10" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: rows }).map((_, i) => (
            <TableRow key={i}>
              <TableCell>
                <div className="flex flex-col gap-1.5">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-40" />
                </div>
              </TableCell>
              <TableCell>
                <Skeleton className="h-4 w-16" />
              </TableCell>
              <TableCell>
                <Skeleton className="h-4 w-14" />
              </TableCell>
              <TableCell>
                <Skeleton className="h-5 w-20 rounded-full" />
              </TableCell>
              <TableCell>
                <Skeleton className="h-4 w-20" />
              </TableCell>
              <TableCell>
                <Skeleton className="size-6 rounded-md" />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function RecentUsersTable({ users }: { users: RecentUser[] }) {
  return (
    <div className="overflow-x-auto thin-scrollbar">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Пользователь</TableHead>
            <TableHead>Сайт</TableHead>
            <TableHead>Тариф</TableHead>
            <TableHead>Статус подписки</TableHead>
            <TableHead>Регистрация</TableHead>
            <TableHead className="w-10" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.map((user) => {
            const status = subscriptionStatusMeta[user.status];
            return (
              <TableRow key={user.id}>
                <TableCell>
                  <div className="flex flex-col">
                    <span className="font-medium text-foreground">{user.name}</span>
                    <span className="text-xs text-muted-foreground">{user.email}</span>
                  </div>
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {siteLabel[user.site]}
                </TableCell>
                <TableCell className="whitespace-nowrap">{user.plan}</TableCell>
                <TableCell>
                  <Badge
                    variant="outline"
                    className={cn("whitespace-nowrap font-medium", status.className)}
                  >
                    {status.label}
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {formatRelativeTime(user.registeredAt)}
                </TableCell>
                <TableCell>
                  <RowAction user={user} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
