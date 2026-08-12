import { Cpu, HardDrive, MemoryStick } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import type { SystemHealth } from "@/api/admin"
import { cn } from "@/lib/utils"

interface HealthCardsProps {
  data?: SystemHealth | null
  loading?: boolean
}

function HealthCardSkeleton() {
  return (
    <Card>
      <CardHeader className="pb-2">
        <Skeleton className="h-4 w-24" />
      </CardHeader>
      <CardContent className="space-y-3">
        <Skeleton className="h-8 w-16" />
        <Skeleton className="h-2 w-full" />
      </CardContent>
    </Card>
  )
}

export function HealthCards({ data, loading }: HealthCardsProps) {
  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <HealthCardSkeleton />
        <HealthCardSkeleton />
        <HealthCardSkeleton />
      </div>
    )
  }

  if (!data) return null

  const ramUsedPercent =
    data.ramTotalGb > 0
      ? Math.round(((data.ramTotalGb - data.ramFreeGb) / data.ramTotalGb) * 100)
      : 0

  const cards = [
    {
      title: "Загрузка CPU",
      value: `${data.cpuPercent}%`,
      percent: data.cpuPercent,
      icon: Cpu,
      warn: data.cpuPercent > 80,
    },
    {
      title: "Свободно RAM",
      value: `${data.ramFreeGb.toFixed(1)} Гб`,
      percent: ramUsedPercent,
      icon: MemoryStick,
      subtitle: `из ${data.ramTotalGb.toFixed(1)} Гб`,
      warn: data.ramFreeGb < 1,
    },
    {
      title: "Место на диске",
      value: `${data.diskUsedPercent}%`,
      percent: data.diskUsedPercent,
      icon: HardDrive,
      warn: data.diskUsedPercent > 85,
    },
  ]

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {cards.map((card) => {
        const Icon = card.icon
        return (
          <Card key={card.title}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {card.title}
              </CardTitle>
              <Icon className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-baseline gap-2">
                <span
                  className={cn(
                    "text-2xl font-semibold tabular-nums",
                    card.warn && "text-warning"
                  )}
                >
                  {card.value}
                </span>
                {card.subtitle && (
                  <span className="text-xs text-muted-foreground">{card.subtitle}</span>
                )}
              </div>
              <Progress value={card.percent} className={cn(card.warn && "[&>div]:bg-warning")} />
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
