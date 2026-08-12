import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, ArrowUpRight, Globe, RefreshCw, ShieldCheck } from 'lucide-react'

import { ErrorState } from '@/components/common/error-state'
import { SectionCard } from '@/components/common/section-card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { HealthCards } from '../components/health-cards'
import { UsersTable } from '../components/users-table'
import { useAsyncAction } from '@/hooks/use-async-action'
import { useQuery } from '@/hooks/use-query'
import { mockApi } from '@/data/mock-api'
import { formatTime } from '@/lib/format'
import type { NeobrainUser } from '@/data/types'

export function MonitoringPage() {
  const health = useQuery(mockApi.getHealth)
  const usersQuery = useQuery(mockApi.getUsers)
  const [users, setUsers] = useState<NeobrainUser[]>()

  const visibleUsers = users ?? usersQuery.data

  const handleUserChanged = useCallback(
    (updated: NeobrainUser) => {
      setUsers((current) =>
        (current ?? usersQuery.data ?? []).map((user) => (user.id === updated.id ? updated : user)),
      )
    },
    [usersQuery.data],
  )

  const refresh = useAsyncAction(
    async () => {
      await Promise.all([health.refetch(), usersQuery.refetch()])
      setUsers(undefined)
    },
    {
      successMessage: 'Метрики сервера обновлены',
      successDescription: 'Данные получены с vps-neobrain-01',
    },
  )

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <Card className="brand-glow overflow-hidden py-4">
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-col gap-2">
            {health.loading ? (
              <>
                <Skeleton className="h-5 w-52" />
                <Skeleton className="h-4 w-72" />
              </>
            ) : health.data ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-semibold tracking-tight">
                    {health.data.hostname}
                  </span>
                  <Badge variant="success" className="gap-1">
                    <ShieldCheck />
                    Работает
                  </Badge>
                  <Badge variant="outline" className="gap-1">
                    <Globe />
                    {health.data.region}
                  </Badge>
                </div>
                <p className="text-muted-foreground text-sm">
                  Аптайм {health.data.uptime} · Load average{' '}
                  <span className="tabular-nums">{health.data.load.join(' / ')}</span> · проверено в{' '}
                  {formatTime(health.data.checkedAt)}
                </p>
              </>
            ) : null}
          </div>

          <Button
            variant="outline"
            loading={refresh.pending}
            onClick={() => void refresh.run()}
            className="w-full sm:w-auto"
          >
            {refresh.pending ? null : <RefreshCw />}
            {refresh.pending ? 'Обновляем…' : 'Обновить метрики'}
          </Button>
        </CardContent>
      </Card>

      {health.error ? (
        <ErrorState description={health.error.message} onRetry={health.refetch} />
      ) : (
        <HealthCards metrics={health.data?.metrics} loading={health.loading} />
      )}

      <SectionCard
        title="Последние регистрации"
        description="Новые пользователи Neobrain и статус их подписки"
        contentClassName="px-0"
        action={
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/users">
              Все пользователи
              <ArrowUpRight />
            </Link>
          </Button>
        }
      >
        {usersQuery.error ? (
          <div className="px-5">
            <ErrorState description={usersQuery.error.message} onRetry={usersQuery.refetch} />
          </div>
        ) : (
          <UsersTable
            users={visibleUsers?.slice(0, 5)}
            loading={usersQuery.loading}
            onChanged={handleUserChanged}
            showAmount={false}
          />
        )}
      </SectionCard>

      <Card className="py-4">
        <CardContent className="text-muted-foreground flex items-center gap-2 text-xs">
          <Activity className="size-3.5 shrink-0" />
          <span className="truncate">
            Автообновление раз в 60 секунд. Последние инциденты отсутствуют.
          </span>
        </CardContent>
      </Card>
    </div>
  )
}
