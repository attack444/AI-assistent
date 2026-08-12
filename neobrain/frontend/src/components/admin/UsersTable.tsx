import { BadgeCheck, Clock, XCircle } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { AdminUser } from "@/api/admin"
import { cn } from "@/lib/utils"

interface UsersTableProps {
  users?: AdminUser[]
  loading?: boolean
}

const STATUS_LABELS: Record<AdminUser["subscriptionStatus"], string> = {
  active: "Активна",
  trial: "Пробный",
  expired: "Истекла",
  none: "Нет",
}

function StatusBadge({ status }: { status: AdminUser["subscriptionStatus"] }) {
  const icons = {
    active: BadgeCheck,
    trial: Clock,
    expired: XCircle,
    none: XCircle,
  }
  const Icon = icons[status]
  const colors = {
    active: "text-success bg-success/10",
    trial: "text-warning bg-warning/10",
    expired: "text-destructive bg-destructive/10",
    none: "text-muted-foreground bg-muted",
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium",
        colors[status]
      )}
    >
      <Icon className="size-3" />
      {STATUS_LABELS[status]}
    </span>
  )
}

export function UsersTable({ users, loading }: UsersTableProps) {
  if (loading) {
    return (
      <div className="rounded-lg border border-border">
        <div className="border-b border-border p-4">
          <Skeleton className="h-5 w-48" />
        </div>
        <div className="space-y-3 p-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-border">
      <div className="border-b border-border p-4">
        <h2 className="text-sm font-semibold">Последние зарегистрированные пользователи</h2>
        <p className="text-xs text-muted-foreground">Статус подписки и баланс</p>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Email</TableHead>
              <TableHead>Имя</TableHead>
              <TableHead>Роль</TableHead>
              <TableHead>Подписка</TableHead>
              <TableHead className="text-right">Баланс, ₽</TableHead>
              <TableHead>Регистрация</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users?.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground">
                  Нет пользователей
                </TableCell>
              </TableRow>
            )}
            {users?.map((user) => (
              <TableRow key={user.id}>
                <TableCell className="font-medium max-w-[180px] truncate">{user.email}</TableCell>
                <TableCell className="max-w-[120px] truncate">
                  {user.displayName || "—"}
                </TableCell>
                <TableCell>{user.role}</TableCell>
                <TableCell>
                  <StatusBadge status={user.subscriptionStatus} />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {user.balanceRub.toFixed(2)}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {new Date(user.createdAt).toLocaleDateString("ru-RU")}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
