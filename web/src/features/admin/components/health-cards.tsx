import { Cpu, HardDrive, MemoryStick, Minus, TrendingDown, TrendingUp } from 'lucide-react'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
import { formatPercent } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ServerMetric } from '@/data/types'

const metricIcons = {
  cpu: Cpu,
  ram: MemoryStick,
  disk: HardDrive,
} as const

const trendIcons = {
  up: TrendingUp,
  down: TrendingDown,
  flat: Minus,
} as const

const statusStyles = {
  ok: { bar: 'bg-primary', badge: 'default' },
  warn: { bar: 'bg-warning', badge: 'warning' },
  critical: { bar: 'bg-destructive', badge: 'destructive' },
} as const

function HealthCard({ metric }: { metric: ServerMetric }) {
  const Icon = metricIcons[metric.id]
  const TrendIcon = trendIcons[metric.trend]
  const style = statusStyles[metric.status]

  return (
    <Card className="gap-3">
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <div className="flex min-w-0 items-center gap-2">
          <span className="bg-muted text-muted-foreground grid size-7 shrink-0 place-items-center rounded-md">
            <Icon className="size-4" />
          </span>
          <CardTitle className="truncate text-sm font-medium">{metric.label}</CardTitle>
        </div>
        <Badge variant={style.badge} className="shrink-0 gap-1">
          <TrendIcon />
          {metric.trendValue}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-baseline gap-2">
          <span className="text-3xl font-semibold tracking-tight tabular-nums">
            {formatPercent(metric.percent)}
          </span>
          <span className="text-muted-foreground truncate text-xs">{metric.detail}</span>
        </div>
        <Progress
          value={metric.percent}
          indicatorClassName={cn(style.bar)}
          aria-label={`${metric.label}: ${formatPercent(metric.percent)}`}
        />
      </CardContent>
    </Card>
  )
}

function HealthCardSkeleton() {
  return (
    <Card className="gap-3">
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <div className="flex items-center gap-2">
          <Skeleton className="size-7 rounded-md" />
          <Skeleton className="h-4 w-28" />
        </div>
        <Skeleton className="h-5 w-14 rounded-md" />
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-baseline gap-2">
          <Skeleton className="h-8 w-16" />
          <Skeleton className="h-3 w-24" />
        </div>
        <Skeleton className="h-2 w-full rounded-full" />
      </CardContent>
    </Card>
  )
}

export function HealthCards({
  metrics,
  loading,
}: {
  metrics: ServerMetric[] | undefined
  loading: boolean
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-3">
      {loading || !metrics
        ? [0, 1, 2].map((index) => <HealthCardSkeleton key={index} />)
        : metrics.map((metric) => <HealthCard key={metric.id} metric={metric} />)}
    </div>
  )
}
