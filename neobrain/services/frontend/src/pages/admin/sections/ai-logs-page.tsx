import { useEffect, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { aiLogs, formatRelativeTime } from "@/data/mock-admin";

export function AiLogsPage() {
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const timeout = setTimeout(() => setIsLoading(false), 1000);
    return () => clearTimeout(timeout);
  }, []);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">Логи ИИ</h1>
        <p className="text-sm text-muted-foreground">
          История задач LLM-gateway: модель, токены и стоимость в рублях.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Последние задачи</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto thin-scrollbar">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Задача</TableHead>
                <TableHead>Модель</TableHead>
                <TableHead>Токены</TableHead>
                <TableHead>Стоимость</TableHead>
                <TableHead>Статус</TableHead>
                <TableHead>Время</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading
                ? Array.from({ length: 4 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-16" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-12" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-14" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                    </TableRow>
                  ))
                : aiLogs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="font-mono text-xs font-medium">{log.task}</TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {log.model}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {log.tokens.toLocaleString("ru-RU")}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {log.costRub.toFixed(1)} ₽
                      </TableCell>
                      <TableCell>
                        {log.status === "success" ? (
                          <Badge
                            variant="outline"
                            className="gap-1 border-success/20 bg-success/10 text-success"
                          >
                            <CheckCircle2 className="size-3" /> Успех
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="gap-1 border-destructive/20 bg-destructive/10 text-destructive"
                          >
                            <XCircle className="size-3" /> Ошибка
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {formatRelativeTime(log.createdAt)}
                      </TableCell>
                    </TableRow>
                  ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
