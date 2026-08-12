import { useCallback, useMemo, useState } from 'react'
import { Search, UserPlus } from 'lucide-react'

import { ErrorState } from '@/components/common/error-state'
import { SectionCard } from '@/components/common/section-card'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { UsersTable } from '../components/users-table'
import { useAsyncAction } from '@/hooks/use-async-action'
import { useQuery } from '@/hooks/use-query'
import { mockApi } from '@/data/mock-api'
import { formatRub } from '@/lib/format'
import type { NeobrainUser, SubscriptionStatus } from '@/data/types'

type Filter = 'all' | SubscriptionStatus

const filters: Array<{ value: Filter; label: string }> = [
  { value: 'all', label: 'Все' },
  { value: 'active', label: 'Активные' },
  { value: 'trial', label: 'Пробные' },
  { value: 'past_due', label: 'Просроченные' },
  { value: 'canceled', label: 'Отменённые' },
]

export function UsersPage() {
  const query = useQuery(mockApi.getUsers)
  const [override, setOverride] = useState<NeobrainUser[]>()
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')

  const users = override ?? query.data

  const handleChanged = useCallback(
    (updated: NeobrainUser) => {
      setOverride((current) =>
        (current ?? query.data ?? []).map((user) => (user.id === updated.id ? updated : user)),
      )
    },
    [query.data],
  )

  const visible = useMemo(() => {
    if (!users) return undefined
    const needle = search.trim().toLowerCase()
    return users.filter((user) => {
      const matchesFilter = filter === 'all' || user.status === filter
      const matchesSearch =
        needle.length === 0 ||
        user.name.toLowerCase().includes(needle) ||
        user.email.toLowerCase().includes(needle)
      return matchesFilter && matchesSearch
    })
  }, [users, filter, search])

  const mrr = useMemo(
    () =>
      (users ?? [])
        .filter((user) => user.status === 'active')
        .reduce((total, user) => total + user.amount, 0),
    [users],
  )

  const invite = useAsyncAction(async () => mockApi.saveFile('invite'), {
    successMessage: 'Приглашение отправлено',
    successDescription: 'Ссылка действует 48 часов',
  })

  const stats = [
    { label: 'Всего пользователей', value: users?.length ?? 0 },
    {
      label: 'Активных подписок',
      value: (users ?? []).filter((user) => user.status === 'active').length,
    },
    { label: 'MRR', value: formatRub(mrr) },
  ]

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <div className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-3">
        {stats.map((stat) => (
          <Card key={stat.label} className="py-4">
            <CardContent className="space-y-1">
              <p className="text-muted-foreground text-xs">{stat.label}</p>
              {query.loading ? (
                <Skeleton className="h-7 w-20" />
              ) : (
                <p className="text-2xl font-semibold tracking-tight tabular-nums">{stat.value}</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <SectionCard
        title="Пользователи Neobrain"
        description="Фильтруйте по статусу подписки и управляйте доступом"
        contentClassName="px-0"
        action={
          <Button loading={invite.pending} onClick={() => void invite.run()}>
            {invite.pending ? null : <UserPlus />}
            Пригласить
          </Button>
        }
      >
        <div className="flex flex-col gap-3 px-5 pb-4 lg:flex-row lg:items-center lg:justify-between">
          <Tabs value={filter} onValueChange={(value) => setFilter(value as Filter)}>
            <TabsList className="scrollbar-thin w-full max-w-full overflow-x-auto lg:w-fit lg:self-start">
              {filters.map((item) => (
                <TabsTrigger key={item.value} value={item.value} className="flex-none lg:flex-1">
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          <div className="relative lg:w-64">
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Имя или e-mail"
              aria-label="Поиск пользователей"
              className="pl-9"
            />
          </div>
        </div>

        {query.error ? (
          <div className="px-5">
            <ErrorState description={query.error.message} onRetry={query.refetch} />
          </div>
        ) : (
          <UsersTable users={visible} loading={query.loading} onChanged={handleChanged} />
        )}
      </SectionCard>
    </div>
  )
}
