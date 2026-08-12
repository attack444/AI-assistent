"use client";

import { Cpu, HardDrive, MemoryStick } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import type { HealthMetrics } from "@/lib/mock-data";
import { cn } from "@/lib/utils";

function tone(percent: number) {
  if (percent >= 85) return "bg-destructive";
  if (percent >= 70) return "bg-warning";
  return "bg-primary";
}

function HealthCardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-4 w-28" />
      </CardHeader>
      <CardContent className="space-y-3">
        <Skeleton className="h-8 w-20" />
        <Skeleton className="h-2 w-full" />
        <Skeleton className="h-3 w-36" />
      </CardContent>
    </Card>
  );
}

export function HealthCardsSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      <HealthCardSkeleton />
      <HealthCardSkeleton />
      <HealthCardSkeleton />
    </div>
  );
}

export function HealthCards({ metrics }: { metrics: HealthMetrics }) {
  const ramUsedPercent = Math.round(
    ((metrics.ramTotalGb - metrics.ramFreeGb) / metrics.ramTotalGb) * 100
  );

  const items = [
    {
      title: "Загрузка CPU",
      value: `${metrics.cpuPercent}%`,
      progress: metrics.cpuPercent,
      hint: "Средняя нагрузка за 5 мин",
      icon: Cpu,
    },
    {
      title: "Свободно RAM",
      value: `${metrics.ramFreeGb.toFixed(1)} Гб`,
      progress: ramUsedPercent,
      hint: `Из ${metrics.ramTotalGb} Гб · занято ${ramUsedPercent}%`,
      icon: MemoryStick,
    },
    {
      title: "Место на диске",
      value: `${metrics.diskPercent}%`,
      progress: metrics.diskPercent,
      hint: "Использовано на корневом томе",
      icon: HardDrive,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <Card key={item.title} className="overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle>{item.title}</CardTitle>
              <Icon className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="text-3xl font-semibold tracking-tight text-foreground">
                {item.value}
              </div>
              <Progress
                value={item.progress}
                indicatorClassName={cn(tone(item.progress))}
              />
              <p className="text-xs text-muted-foreground">{item.hint}</p>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
