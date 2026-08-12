"use client";

import { Cpu, HardDrive, MemoryStick } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import type { ServerHealth } from "@/lib/mock-data";
import { cn } from "@/lib/utils";

function toneForPercent(value: number) {
  if (value >= 85) return "bg-destructive";
  if (value >= 70) return "bg-warning";
  return "bg-primary";
}

export function HealthCardsSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {[0, 1, 2].map((i) => (
        <Card key={i}>
          <CardHeader>
            <Skeleton className="h-4 w-28" />
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-2 w-full" />
            <Skeleton className="h-3 w-36" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function HealthCards({ health }: { health: ServerHealth }) {
  const ramUsedPercent = Math.round(
    ((health.ramTotalGb - health.ramFreeGb) / health.ramTotalGb) * 100
  );

  const cards = [
    {
      title: "Загрузка CPU",
      icon: Cpu,
      valueLabel: `${health.cpuPercent}%`,
      progress: health.cpuPercent,
      hint: "Среднее за 1 минуту",
    },
    {
      title: "Свободно RAM",
      icon: MemoryStick,
      valueLabel: `${health.ramFreeGb.toFixed(1)} Гб`,
      progress: ramUsedPercent,
      hint: `из ${health.ramTotalGb} Гб · занято ${ramUsedPercent}%`,
    },
    {
      title: "Место на диске",
      icon: HardDrive,
      valueLabel: `${health.diskUsedPercent}%`,
      progress: health.diskUsedPercent,
      hint: "Использовано на корневом разделе",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <Card key={card.title} className="overflow-hidden">
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="flex items-center gap-2">
                <Icon className="h-4 w-4 text-muted-foreground" />
                {card.title}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-3xl font-semibold tracking-tight tabular-nums">
                {card.valueLabel}
              </p>
              <Progress
                value={card.progress}
                indicatorClassName={cn(toneForPercent(card.progress))}
              />
              <p className="text-xs text-muted-foreground">{card.hint}</p>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
