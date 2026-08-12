import { Cpu, HardDrive, MemoryStick } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ServerHealthMetric } from "@/data/mock-admin";

const iconByMetric: Record<string, LucideIcon> = {
  cpu: Cpu,
  ram: MemoryStick,
  disk: HardDrive,
};

const toneClasses: Record<ServerHealthMetric["tone"], string> = {
  default: "text-primary",
  warning: "text-warning",
  destructive: "text-destructive",
};

export function ServerHealthCardSkeleton() {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="size-8 rounded-lg" />
      </CardHeader>
      <CardContent className="space-y-3">
        <Skeleton className="h-8 w-16" />
        <Skeleton className="h-2 w-full rounded-full" />
        <Skeleton className="h-3 w-32" />
      </CardContent>
    </Card>
  );
}

export function ServerHealthCard({ metric }: { metric: ServerHealthMetric }) {
  const Icon = iconByMetric[metric.id] ?? Cpu;

  return (
    <Card className="transition-colors hover:border-primary/40">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {metric.label}
        </CardTitle>
        <div
          className={cn(
            "flex size-8 items-center justify-center rounded-lg bg-muted",
            toneClasses[metric.tone],
          )}
        >
          <Icon className="size-4" />
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="text-2xl font-semibold tracking-tight text-foreground">
          {metric.value}%
        </div>
        <Progress
          value={metric.value}
          className={cn(
            metric.tone === "warning" &&
              "[&_[data-slot=progress-indicator]]:bg-warning",
            metric.tone === "destructive" &&
              "[&_[data-slot=progress-indicator]]:bg-destructive",
          )}
        />
        <p className="text-xs text-muted-foreground">{metric.hint}</p>
      </CardContent>
    </Card>
  );
}
