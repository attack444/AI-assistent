import { Gamepad2, Sparkles } from "lucide-react";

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
import type { RegisteredUser, SubscriptionStatus } from "@/lib/mock-data";

const statusLabels: Record<
  SubscriptionStatus,
  { label: string; variant: "success" | "secondary" | "destructive" | "warning" }
> = {
  active: { label: "Активна", variant: "success" },
  trial: { label: "Триал", variant: "secondary" },
  past_due: { label: "Просрочена", variant: "warning" },
  canceled: { label: "Отменена", variant: "destructive" },
};

function StatusBadge({ status }: { status: SubscriptionStatus }) {
  const { label, variant } = statusLabels[status];
  return <Badge variant={variant}>{label}</Badge>;
}

function SiteBadge({ site }: { site: RegisteredUser["site"] }) {
  if (site === "5mb2") {
    return (
      <Badge variant="brand5mb2" className="gap-1">
        <Gamepad2 className="size-3" /> 5mb2.ru
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="gap-1 text-brand-neobrain border-brand-neobrain/30">
      <Sparkles className="size-3" /> NeoBrain
    </Badge>
  );
}

export function UsersTable({
  users,
  isLoading,
}: {
  users: RegisteredUser[];
  isLoading?: boolean;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Пользователь</TableHead>
          <TableHead>Сайт</TableHead>
          <TableHead>Дата регистрации</TableHead>
          <TableHead>Тариф</TableHead>
          <TableHead>Подписка</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {isLoading
          ? Array.from({ length: 5 }).map((_, i) => (
              <TableRow key={i}>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Skeleton className="size-8 rounded-full" />
                    <div className="space-y-1.5">
                      <Skeleton className="h-3.5 w-28" />
                      <Skeleton className="h-3 w-36" />
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <Skeleton className="h-5 w-20 rounded-md" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-3.5 w-28" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-3.5 w-16" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-5 w-20 rounded-md" />
                </TableCell>
              </TableRow>
            ))
          : users.map((user) => (
              <TableRow key={user.id}>
                <TableCell>
                  <div className="flex items-center gap-2.5">
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">
                      {user.name
                        .split(" ")
                        .map((part) => part[0])
                        .slice(0, 2)
                        .join("")}
                    </div>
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
                  <SiteBadge site={user.site} />
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {user.registeredAt}
                </TableCell>
                <TableCell className="text-sm">{user.plan}</TableCell>
                <TableCell>
                  <StatusBadge status={user.status} />
                </TableCell>
              </TableRow>
            ))}
      </TableBody>
    </Table>
  );
}
