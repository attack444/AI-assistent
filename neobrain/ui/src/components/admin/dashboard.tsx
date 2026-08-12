"use client";

import * as React from "react";
import { RefreshCw } from "lucide-react";
import { AdminSidebar } from "@/components/admin/sidebar";
import {
  HealthCards,
  HealthCardsSkeleton,
} from "@/components/admin/health-cards";
import {
  UsersTable,
  UsersTableSkeleton,
} from "@/components/admin/users-table";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import {
  delay,
  MOCK_HEALTH,
  MOCK_USERS,
  type HealthMetrics,
  type UserRow,
} from "@/lib/mock-data";

export function AdminDashboard() {
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [health, setHealth] = React.useState<HealthMetrics | null>(null);
  const [users, setUsers] = React.useState<UserRow[]>([]);

  const load = React.useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      await delay(isRefresh ? 700 : 1100);
      // Небольшая вариация метрик при обновлении
      const jitter = isRefresh ? Math.floor(Math.random() * 8) - 3 : 0;
      setHealth({
        ...MOCK_HEALTH,
        cpuPercent: Math.min(98, Math.max(8, MOCK_HEALTH.cpuPercent + jitter)),
      });
      setUsers(MOCK_USERS);
      if (isRefresh) {
        toast.success("Данные сервера обновлены");
      }
    } catch {
      toast.error("Ошибка: не удалось загрузить данные");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void load(false);
  }, [load]);

  return (
    <div className="flex min-h-screen bg-background">
      <AdminSidebar />
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="hidden items-center justify-between gap-3 border-b border-border px-6 py-4 md:flex">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">
              Мониторинг VPS
            </h1>
            <p className="text-sm text-muted-foreground">
              Здоровье сервера и последние регистрации
            </p>
          </div>
          <Button
            variant="outline"
            loading={refreshing}
            disabled={loading || refreshing}
            onClick={() => void load(true)}
          >
            <RefreshCw />
            Обновить
          </Button>
        </header>

        <div className="flex-1 space-y-6 p-4 md:p-6">
          <div className="flex items-center justify-between gap-3 md:hidden">
            <div>
              <h1 className="text-base font-semibold">Мониторинг VPS</h1>
              <p className="text-xs text-muted-foreground">
                Здоровье сервера и регистрации
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              loading={refreshing}
              disabled={loading || refreshing}
              onClick={() => void load(true)}
            >
              <RefreshCw />
              Обновить
            </Button>
          </div>

          {loading || !health ? (
            <HealthCardsSkeleton />
          ) : (
            <HealthCards metrics={health} />
          )}

          {loading ? <UsersTableSkeleton /> : <UsersTable users={users} />}
        </div>
      </main>
    </div>
  );
}
