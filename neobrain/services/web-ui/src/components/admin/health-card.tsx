import type { LucideIcon } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type HealthCardProps = {
  title: string;
  icon: LucideIcon;
  value: string;
  helperText: string;
  progressValue: number;
  tone?: "default" | "warning" | "destructive";
  isLoading?: boolean;
};

const toneClasses: Record<NonNullable<HealthCardProps["tone"]>, string> = {
  default: "",
  warning: "[&>div]:bg-warning",
  destructive: "[&>div]:bg-destructive",
};

export function HealthCard({
  title,
  icon: Icon,
  value,
  helperText,
  progressValue,
  tone = "default",
  isLoading,
}: HealthCardProps) {
  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-4 w-28" />
          <Skeleton className="size-8 rounded-lg" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-7 w-20" />
          <Skeleton className="h-2 w-full rounded-full" />
          <Skeleton className="h-3 w-32" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-4" />
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-2xl font-semibold tracking-tight">{value}</p>
        <Progress
          value={progressValue}
          className={cn(toneClasses[tone])}
        />
        <p className="text-xs text-muted-foreground">{helperText}</p>
      </CardContent>
    </Card>
  );
}
