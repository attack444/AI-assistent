import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAsyncAction } from "@/hooks/use-async-action";
import { recentUsers, serverHealthMetrics } from "@/data/mock-admin";
import {
  ServerHealthCard,
  ServerHealthCardSkeleton,
} from "@/pages/admin/components/server-health-card";
import {
  RecentUsersTable,
  RecentUsersTableSkeleton,
} from "@/pages/admin/components/recent-users-table";

/** Имитация загрузки данных из БД — до ответа показываем скелетоны. */
function useDelayedData<T>(data: T, delayMs: number) {
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setIsLoading(true);
    const timeout = setTimeout(() => setIsLoading(false), delayMs);
    return () => clearTimeout(timeout);
  }, [delayMs]);

  return { data, isLoading };
}

export function MonitoringPage() {
  const { data: metrics, isLoading: metricsLoading } = useDelayedData(
    serverHealthMetrics,
    900,
  );
  const { data: users, isLoading: usersLoading } = useDelayedData(recentUsers, 1400);

  const { run: refresh, isPending: isRefreshing } = useAsyncAction(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    toast.success("Показатели сервера обновлены");
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Мониторинг VPS
          </h1>
          <p className="text-sm text-muted-foreground">
            Состояние сервера в реальном времени и последние регистрации.
          </p>
        </div>
        <Button variant="outline" disabled={isRefreshing} onClick={() => refresh()}>
          <RefreshCw className={isRefreshing ? "animate-spin" : ""} />
          {isRefreshing ? "Обновляем…" : "Обновить"}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {metricsLoading
          ? Array.from({ length: 3 }).map((_, i) => <ServerHealthCardSkeleton key={i} />)
          : metrics.map((metric) => <ServerHealthCard key={metric.id} metric={metric} />)}
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Последние регистрации</CardTitle>
          <span className="text-xs text-muted-foreground">
            {usersLoading ? "Загрузка…" : `${users.length} новых пользователей`}
          </span>
        </CardHeader>
        <CardContent>
          {usersLoading ? (
            <RecentUsersTableSkeleton />
          ) : (
            <RecentUsersTable users={users} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
