import { useMemo } from 'react'
import { CircleAlert, Download, Info, RefreshCw, TriangleAlert } from 'lucide-react'

import { ErrorState } from '@/components/common/error-state'
import { SectionCard } from '@/components/common/section-card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useAsyncAction } from '@/hooks/use-async-action'
import { useQuery } from '@/hooks/use-query'
import { mockApi } from '@/data/mock-api'
import { formatRelative, formatRub, formatTime } from '@/lib/format'
import type { AiLogLevel } from '@/data/types'

const levelMeta: Record<
  AiLogLevel,
  { label: string; variant: 'secondary' | 'warning' | 'destructive'; icon: typeof Info }
> = {
  info: { label: 'info', variant: 'secondary', icon: Info },
  warn: { label: 'warn', variant: 'warning', icon: TriangleAlert },
  error: { label: 'error', variant: 'destructive', icon: CircleAlert },
}

export function AiLogsPage() {
  const query = useQuery(mockApi.getAiLogs)

  const totals = useMemo(() => {
    const logs = query.data ?? []
    return {
      requests: logs.length,
      tokens: logs.reduce((sum, log) => sum + log.tokens, 0),
      cost: logs.reduce((sum, log) => sum + log.costRub, 0),
      errors: logs.filter((log) => log.level === 'error').length,
    }
  }, [query.data])

  const refresh = useAsyncAction(query.refetch, { successMessage: 'Логи обновлены' })
  const exportLogs = useAsyncAction(async () => mockApi.saveFile('ai-logs.csv'), {
    successMessage: 'Экспорт готов: ai-logs.csv',
  })

  const stats = [
    { label: 'Запросов за час', value: totals.requests },
    { label: 'Токенов', value: totals.tokens.toLocaleString('ru-RU') },
    { label: 'Стоимость', value: formatRub(totals.cost) },
    { label: 'Ошибок', value: totals.errors },
  ]

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label} className="py-4">
            <CardContent className="space-y-1">
              <p className="text-muted-foreground text-xs">{stat.label}</p>
              {query.loading ? (
                <Skeleton className="h-7 w-16" />
              ) : (
                <p className="text-2xl font-semibold tracking-tight tabular-nums">{stat.value}</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <SectionCard
        title="Журнал запросов к ИИ"
        description="Каждая строка — вызов модели через llm-gateway"
        contentClassName="px-0"
        action={
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              loading={exportLogs.pending}
              onClick={() => void exportLogs.run()}
            >
              {exportLogs.pending ? null : <Download />}
              Экспорт
            </Button>
            <Button size="sm" loading={refresh.pending} onClick={() => void refresh.run()}>
              {refresh.pending ? null : <RefreshCw />}
              Обновить
            </Button>
          </div>
        }
      >
        {query.error ? (
          <div className="px-5">
            <ErrorState description={query.error.message} onRetry={query.refetch} />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Время</TableHead>
                <TableHead>Уровень</TableHead>
                <TableHead>Модель</TableHead>
                <TableHead>Маршрут</TableHead>
                <TableHead>Пользователь</TableHead>
                <TableHead>Токены</TableHead>
                <TableHead>Стоимость</TableHead>
                <TableHead>Задержка</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.loading
                ? Array.from({ length: 5 }, (_, index) => (
                    <TableRow key={index}>
                      {Array.from({ length: 8 }, (_, cell) => (
                        <TableCell key={cell}>
                          <Skeleton className="h-4 w-20" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                : query.data?.map((log) => {
                    const meta = levelMeta[log.level]
                    return (
                      <TableRow key={log.id}>
                        <TableCell className="text-muted-foreground">
                          <span title={formatRelative(log.createdAt)}>
                            {formatTime(log.createdAt)}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge variant={meta.variant} className="gap-1 font-mono">
                            <meta.icon />
                            {meta.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs">{log.model}</TableCell>
                        <TableCell className="text-muted-foreground font-mono text-xs">
                          {log.route}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{log.user}</TableCell>
                        <TableCell className="tabular-nums">
                          {log.tokens.toLocaleString('ru-RU')}
                        </TableCell>
                        <TableCell className="tabular-nums">{formatRub(log.costRub)}</TableCell>
                        <TableCell className="tabular-nums">
                          {(log.latencyMs / 1000).toFixed(1)} с
                        </TableCell>
                      </TableRow>
                    )
                  })}
            </TableBody>
          </Table>
        )}
      </SectionCard>
    </div>
  )
}
