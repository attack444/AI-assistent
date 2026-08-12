"use client";

import {
  CpuIcon,
  HardDriveIcon,
  MemoryStickIcon,
  RefreshCwIcon,
  type LucideIcon,
} from "lucide-react";

import { ActionButton } from "@/components/action-button";
import { Sparkline } from "@/components/sparkline";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { useApi } from "@/hooks/use-api";
import { useAsyncAction } from "@/hooks/use-async-action";
import { formatUptime } from "@/lib/format";
import { HEALTH_BAR, HEALTH_TONES } from "@/lib/labels";
import type { HealthMetric, ServerHealth } from "@/lib/types";
import { cn } from "@/lib/utils";

const ICONS: Record<HealthMetric["id"], LucideIcon> = {
  cpu: CpuIcon,
  ram: MemoryStickIcon,
  disk: HardDriveIcon,
};

export function HealthCards() {
  const { data, isLoading, error, reload } = useApi<ServerHealth>(
    "/api/admin/metrics"
  );

  const refresh = useAsyncAction(async () => reload({ silent: true }), {
    pending: "Опрашиваем сервер…",
    success: "Показатели обновлены",
    error: "Не удалось получить метрики сервера",
  });

  return (
    <section aria-labelledby="health-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 id="health-heading" className="font-heading text-lg font-medium">
            Здоровье сервера
          </h2>
          {isLoading ? (
            <Skeleton className="mt-1 h-4 w-56" />
          ) : (
            <p className="truncate text-sm text-muted-foreground">
              {data
                ? `${data.host} · аптайм ${formatUptime(data.uptimeHours)}`
                : "Данные недоступны"}
            </p>
          )}
        </div>

        <ActionButton
          variant="outline"
          size="sm"
          isPending={refresh.isPending}
          pendingLabel="Обновляем…"
          onClick={() => refresh.run()}
        >
          <RefreshCwIcon data-icon="inline-start" />
          Обновить
        </ActionButton>
      </div>

      {error && !data ? (
        <Card className="border-destructive/30">
          <CardContent className="text-sm text-destructive">
            Не удалось загрузить метрики: {error}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4">
          {isLoading || !data
            ? Array.from({ length: 3 }, (_, index) => (
                <HealthCardSkeleton key={index} />
              ))
            : data.metrics.map((metric) => (
                <HealthCard key={metric.id} metric={metric} />
              ))}
        </div>
      )}
    </section>
  );
}

function HealthCard({ metric }: { metric: HealthMetric }) {
  const Icon = ICONS[metric.id];
  const tone = HEALTH_TONES[metric.level];

  return (
    <Card>
      <CardHeader>
        <CardDescription className="flex items-center gap-2">
          <Icon className="size-4" />
          {metric.label}
        </CardDescription>
        <CardTitle className="text-3xl font-semibold tracking-tight tabular-nums">
          {metric.display}
        </CardTitle>
        <CardAction>
          <Badge variant="outline" className={tone.className}>
            {tone.label}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-2.5">
        <Progress
          value={metric.percent}
          aria-label={`${metric.label}: ${metric.percent}%`}
          className={cn("h-2", HEALTH_BAR[metric.level])}
        />
        <div className="flex items-end justify-between gap-3">
          <p className="min-w-0 truncate text-xs text-muted-foreground">
            {metric.hint}
          </p>
          <Sparkline
            values={metric.history}
            className={cn(
              metric.level === "ok" && "text-primary",
              metric.level === "warn" && "text-warning",
              metric.level === "crit" && "text-destructive"
            )}
          />
        </div>
      </CardContent>
    </Card>
  );
}

function HealthCardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <CardDescription>
          <Skeleton className="h-4 w-28" />
        </CardDescription>
        <CardTitle>
          <Skeleton className="mt-1 h-8 w-24" />
        </CardTitle>
        <CardAction>
          <Skeleton className="h-5 w-16 rounded-full" />
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-2.5">
        <Skeleton className="h-2 w-full rounded-full" />
        <div className="flex items-end justify-between gap-3">
          <Skeleton className="h-3 w-36" />
          <Skeleton className="h-5 w-18" />
        </div>
      </CardContent>
    </Card>
  );
}
