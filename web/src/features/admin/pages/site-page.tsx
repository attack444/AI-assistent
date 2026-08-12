import { useCallback, useState } from 'react'
import { ExternalLink, Gamepad2, PowerOff, RefreshCw, Send } from 'lucide-react'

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
import { formatRelative } from '@/lib/format'
import type { SiteEntry, SiteSummary } from '@/data/types'

const entryStatusMeta = {
  published: { label: 'Опубликовано', variant: 'success' },
  draft: { label: 'Черновик', variant: 'secondary' },
  scheduled: { label: 'Запланировано', variant: 'warning' },
} as const

function EntryRow({ entry, onPublished }: { entry: SiteEntry; onPublished: () => void }) {
  const publish = useAsyncAction(mockApi.publishEntry, {
    successMessage: 'Новость успешно опубликована!',
    successDescription: (title) => title,
    onSuccess: onPublished,
  })

  const meta = entryStatusMeta[entry.status]
  const alreadyPublished = entry.status === 'published'

  return (
    <TableRow>
      <TableCell className="max-w-[18rem]">
        <div className="flex flex-col">
          <span className="truncate font-medium">{entry.title}</span>
          <span className="text-muted-foreground truncate text-xs">/{entry.slug}</span>
        </div>
      </TableCell>
      <TableCell>
        <Badge variant="outline">{entry.type}</Badge>
      </TableCell>
      <TableCell>
        <Badge variant={meta.variant}>{meta.label}</Badge>
      </TableCell>
      <TableCell className="text-muted-foreground tabular-nums">
        {entry.views.toLocaleString('ru-RU')}
      </TableCell>
      <TableCell className="text-muted-foreground">{formatRelative(entry.updatedAt)}</TableCell>
      <TableCell className="text-right">
        <Button
          size="sm"
          loading={publish.pending}
          disabled={alreadyPublished || publish.pending}
          onClick={() => void publish.run(entry.id)}
        >
          {publish.pending ? null : <Send />}
          {alreadyPublished ? 'Опубликовано' : 'Опубликовать'}
        </Button>
      </TableCell>
    </TableRow>
  )
}

export function SitePage() {
  const query = useQuery(mockApi.getSite)
  const [site, setSite] = useState<SiteSummary>()

  const data = site ?? query.data

  const reload = useCallback(async () => {
    setSite(await mockApi.getSite())
  }, [])

  const sync = useAsyncAction(mockApi.syncWordpress, {
    successMessage: 'Синхронизация завершена',
    successDescription: (result) => result,
  })

  const togglePower = useAsyncAction(mockApi.toggleSiteState, {
    successMessage: (state) =>
      state === 'online' ? 'Сайт 5mb2.ru снова в сети' : 'Сайт 5mb2.ru переведён в офлайн',
    onSuccess: () => void reload(),
  })

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <Card className="brand-glow py-4">
        <CardContent className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="from-brand-from to-brand-to grid size-10 shrink-0 place-items-center rounded-lg bg-linear-to-br text-white">
              <Gamepad2 className="size-5" />
            </span>
            <div className="min-w-0">
              {query.loading && !data ? (
                <>
                  <Skeleton className="h-5 w-40" />
                  <Skeleton className="mt-2 h-4 w-56" />
                </>
              ) : data ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold tracking-tight">{data.domain}</span>
                    <Badge variant={data.state === 'online' ? 'success' : 'destructive'}>
                      {data.state === 'online' ? 'Онлайн' : 'Офлайн'}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground truncate text-sm">
                    WordPress {data.wordpressVersion} · {data.entries.length} материалов
                  </p>
                </>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              variant="outline"
              loading={togglePower.pending}
              onClick={() => void togglePower.run()}
            >
              {togglePower.pending ? null : <PowerOff />}
              {data?.state === 'online' ? 'Перевести в офлайн' : 'Вернуть в сеть'}
            </Button>
            <Button loading={sync.pending} onClick={() => void sync.run()}>
              {sync.pending ? null : <RefreshCw />}
              Синхронизировать
            </Button>
            <Button asChild variant="ghost">
              <a href="https://5mb2.ru" target="_blank" rel="noreferrer">
                Открыть сайт
                <ExternalLink />
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>

      <SectionCard
        title="Материалы и релизы"
        description="Черновики публикуются в один клик — кнопка блокируется на время запроса"
        contentClassName="px-0"
      >
        {query.error ? (
          <div className="px-5">
            <ErrorState description={query.error.message} onRetry={query.refetch} />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Материал</TableHead>
                <TableHead>Тип</TableHead>
                <TableHead>Статус</TableHead>
                <TableHead>Просмотры</TableHead>
                <TableHead>Обновлён</TableHead>
                <TableHead className="text-right">Действие</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.loading && !data
                ? Array.from({ length: 4 }, (_, index) => (
                    <TableRow key={index}>
                      {Array.from({ length: 6 }, (_, cell) => (
                        <TableCell key={cell}>
                          {cell === 0 ? (
                            <div className="flex flex-col gap-1.5">
                              <Skeleton className="h-3.5 w-48" />
                              <Skeleton className="h-3 w-24" />
                            </div>
                          ) : cell === 5 ? (
                            <div className="flex justify-end">
                              <Skeleton className="h-8 w-32 rounded-md" />
                            </div>
                          ) : (
                            <Skeleton className="h-4 w-20" />
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                : data?.entries.map((entry) => (
                    <EntryRow key={entry.id} entry={entry} onPublished={() => void reload()} />
                  ))}
            </TableBody>
          </Table>
        )}
      </SectionCard>
    </div>
  )
}
