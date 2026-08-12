import { Ban, Ellipsis, Mail, RefreshCw } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAsyncAction } from '@/hooks/use-async-action'
import { mockApi } from '@/data/mock-api'
import { formatDate, formatRelative, formatRub } from '@/lib/format'
import type { NeobrainUser, SubscriptionStatus } from '@/data/types'

const statusMeta: Record<
  SubscriptionStatus,
  { label: string; variant: 'success' | 'default' | 'warning' | 'destructive' | 'secondary' }
> = {
  active: { label: 'Активна', variant: 'success' },
  trial: { label: 'Пробный период', variant: 'default' },
  past_due: { label: 'Просрочена', variant: 'warning' },
  canceled: { label: 'Отменена', variant: 'secondary' },
}

export function SubscriptionBadge({ status }: { status: SubscriptionStatus }) {
  const meta = statusMeta[status]
  return <Badge variant={meta.variant}>{meta.label}</Badge>
}

function UserRow({
  user,
  onChanged,
  showAmount,
}: {
  user: NeobrainUser
  onChanged: (user: NeobrainUser) => void
  showAmount: boolean
}) {
  const extend = useAsyncAction(mockApi.extendSubscription, {
    successMessage: (updated) => `Подписка продлена: ${updated.name}`,
    successDescription: 'Следующее списание через 30 дней',
    onSuccess: onChanged,
  })

  const block = useAsyncAction(mockApi.blockUser, {
    successMessage: (updated) => `Доступ отключён: ${updated.name}`,
    onSuccess: onChanged,
  })

  const canExtend = user.status !== 'canceled'
  const busy = extend.pending || block.pending

  return (
    <TableRow>
      <TableCell className="max-w-[15rem]">
        <div className="flex flex-col">
          <span className="truncate font-medium">{user.name}</span>
          <span className="text-muted-foreground truncate text-xs">{user.email}</span>
        </div>
      </TableCell>
      <TableCell>
        <Badge variant="outline">{user.plan}</Badge>
      </TableCell>
      <TableCell>
        <SubscriptionBadge status={user.status} />
      </TableCell>
      {showAmount ? (
        <TableCell className="tabular-nums">{formatRub(user.amount)}</TableCell>
      ) : null}
      <TableCell className="text-muted-foreground tabular-nums">{user.projects}</TableCell>
      <TableCell className="text-muted-foreground">
        <span title={formatDate(user.registeredAt)}>{formatRelative(user.registeredAt)}</span>
      </TableCell>
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <Button
                  size="sm"
                  variant="outline"
                  loading={extend.pending}
                  disabled={!canExtend || busy}
                  onClick={() => void extend.run(user.id)}
                >
                  {extend.pending ? null : <RefreshCw />}
                  Продлить
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {canExtend
                ? 'Продлить подписку на 30 дней'
                : 'Подписка отменена — продление недоступно'}
            </TooltipContent>
          </Tooltip>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Действия: ${user.name}`}>
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>{user.email}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem>
                <Mail />
                Написать письмо
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                disabled={user.status === 'canceled' || busy}
                onSelect={(event) => {
                  event.preventDefault()
                  void block.run(user.id)
                }}
              >
                <Ban />
                Заблокировать
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </TableCell>
    </TableRow>
  )
}

function UsersTableSkeleton({ rows, columns }: { rows: number; columns: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, rowIndex) => (
        <TableRow key={rowIndex}>
          {Array.from({ length: columns }, (_, cellIndex) => (
            <TableCell key={cellIndex}>
              {cellIndex === 0 ? (
                <div className="flex flex-col gap-1.5">
                  <Skeleton className="h-3.5 w-32" />
                  <Skeleton className="h-3 w-40" />
                </div>
              ) : cellIndex === columns - 1 ? (
                <div className="flex justify-end gap-1">
                  <Skeleton className="h-8 w-24 rounded-md" />
                  <Skeleton className="size-8 rounded-md" />
                </div>
              ) : (
                <Skeleton className="h-4 w-16" />
              )}
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  )
}

export function UsersTable({
  users,
  loading,
  onChanged,
  showAmount = true,
}: {
  users: NeobrainUser[] | undefined
  loading: boolean
  onChanged: (user: NeobrainUser) => void
  showAmount?: boolean
}) {
  const columns = showAmount ? 7 : 6

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Пользователь</TableHead>
          <TableHead>Тариф</TableHead>
          <TableHead>Подписка</TableHead>
          {showAmount ? <TableHead>Сумма</TableHead> : null}
          <TableHead>Проекты</TableHead>
          <TableHead>Регистрация</TableHead>
          <TableHead className="text-right">Действия</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {loading || !users ? (
          <UsersTableSkeleton rows={5} columns={columns} />
        ) : users.length === 0 ? (
          <TableRow>
            <TableCell colSpan={columns} className="text-muted-foreground py-10 text-center">
              Пользователи не найдены
            </TableCell>
          </TableRow>
        ) : (
          users.map((user) => (
            <UserRow key={user.id} user={user} onChanged={onChanged} showAmount={showAmount} />
          ))
        )}
      </TableBody>
    </Table>
  )
}
