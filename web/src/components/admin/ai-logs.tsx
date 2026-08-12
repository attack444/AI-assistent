"use client";

import { useMemo, useState } from "react";
import { RefreshCwIcon, ScrollTextIcon } from "lucide-react";

import { ActionButton } from "@/components/action-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useApi } from "@/hooks/use-api";
import { useAsyncAction } from "@/hooks/use-async-action";
import { formatDateTime, formatNumber, formatRub } from "@/lib/format";
import { LOG_TONES } from "@/lib/labels";
import type { AiLogEntry, LogLevel } from "@/lib/types";

const LEVELS: Array<{ value: LogLevel | "all"; label: string }> = [
  { value: "all", label: "Все уровни" },
  { value: "info", label: "Только info" },
  { value: "warn", label: "Только warn" },
  { value: "error", label: "Только error" },
];

export function AiLogs() {
  const [level, setLevel] = useState<LogLevel | "all">("all");
  const { data, isLoading, error, reload } = useApi<{ entries: AiLogEntry[] }>(
    "/api/admin/logs"
  );

  const entries = useMemo(() => {
    if (!data) return [];
    return level === "all"
      ? data.entries
      : data.entries.filter((entry) => entry.level === level);
  }, [data, level]);

  const refresh = useAsyncAction(async () => reload({ silent: true }), {
    pending: "Подтягиваем свежие логи…",
    success: "Логи обновлены",
    error: "Не удалось обновить логи",
  });

  const totalCost = entries.reduce((sum, entry) => sum + entry.costRub, 0);

  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="border-b pb-4">
        <CardTitle>Логи ИИ</CardTitle>
        <CardDescription>
          {isLoading
            ? "Загружаем историю запросов…"
            : `${formatNumber(entries.length)} записей · расход ${formatRub(totalCost)}`}
        </CardDescription>
        <CardAction className="flex items-center gap-2">
          <Select
            value={level}
            onValueChange={(value) => setLevel(value as LogLevel | "all")}
          >
            <SelectTrigger
              size="sm"
              className="w-36"
              aria-label="Фильтр по уровню"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LEVELS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ActionButton
            variant="outline"
            size="sm"
            isPending={refresh.isPending}
            pendingLabel="Обновляем…"
            onClick={() => refresh.run()}
          >
            <RefreshCwIcon data-icon="inline-start" />
            <span className="hidden sm:inline">Обновить</span>
          </ActionButton>
        </CardAction>
      </CardHeader>

      <CardContent className="px-0">
        {error ? (
          <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <p className="text-sm text-destructive">
              Не удалось загрузить логи: {error}
            </p>
            <Button variant="outline" size="sm" onClick={() => reload()}>
              Повторить
            </Button>
          </div>
        ) : (
          <Table className="min-w-[880px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Время</TableHead>
                <TableHead>Уровень</TableHead>
                <TableHead>Модель</TableHead>
                <TableHead>Действие</TableHead>
                <TableHead>Пользователь</TableHead>
                <TableHead className="text-right">Токены</TableHead>
                <TableHead className="text-right">Стоимость</TableHead>
                <TableHead className="pr-4 text-right">Задержка</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading || !data ? (
                Array.from({ length: 8 }, (_, index) => <RowSkeleton key={index} />)
              ) : entries.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={8} className="py-14">
                    <div className="flex flex-col items-center gap-2 text-center">
                      <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
                        <ScrollTextIcon className="size-5" />
                      </span>
                      <p className="text-sm font-medium">Записей нет</p>
                      <p className="text-xs text-muted-foreground">
                        Для выбранного уровня логов ничего не найдено.
                      </p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                entries.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="pl-4 font-mono text-xs text-muted-foreground">
                      {formatDateTime(entry.createdAt)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={`font-mono text-[11px] ${LOG_TONES[entry.level].className}`}
                      >
                        {LOG_TONES[entry.level].label}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {entry.model}
                    </TableCell>
                    <TableCell className="max-w-[18rem] truncate text-sm">
                      {entry.action}
                    </TableCell>
                    <TableCell className="max-w-[14rem] truncate text-xs text-muted-foreground">
                      {entry.user}
                    </TableCell>
                    <TableCell className="text-right text-sm tabular-nums">
                      {formatNumber(entry.tokens)}
                    </TableCell>
                    <TableCell className="text-right text-sm tabular-nums">
                      {formatRub(entry.costRub)}
                    </TableCell>
                    <TableCell className="pr-4 text-right text-xs tabular-nums text-muted-foreground">
                      {formatNumber(entry.latencyMs)} мс
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function RowSkeleton() {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell className="pl-4">
        <Skeleton className="h-3.5 w-24" />
      </TableCell>
      <TableCell>
        <Skeleton className="h-5 w-14 rounded-full" />
      </TableCell>
      <TableCell>
        <Skeleton className="h-3.5 w-28" />
      </TableCell>
      <TableCell>
        <Skeleton className="h-3.5 w-56" />
      </TableCell>
      <TableCell>
        <Skeleton className="h-3.5 w-40" />
      </TableCell>
      <TableCell>
        <Skeleton className="ml-auto h-3.5 w-14" />
      </TableCell>
      <TableCell>
        <Skeleton className="ml-auto h-3.5 w-16" />
      </TableCell>
      <TableCell className="pr-4">
        <Skeleton className="ml-auto h-3.5 w-16" />
      </TableCell>
    </TableRow>
  );
}
