"use client";

import * as React from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { HealthCards, HealthCardsSkeleton } from "@/components/admin/health-cards";
import { UsersTable, UsersTableSkeleton } from "@/components/admin/users-table";
import { useAsyncAction } from "@/hooks/use-async-action";
import {
  MOCK_HEALTH,
  MOCK_USERS,
  type AdminUser,
  type ServerHealth,
} from "@/lib/mock-data";

async function loadDashboard(): Promise<{
  health: ServerHealth;
  users: AdminUser[];
}> {
  // Имитация загрузки из БД — скелетоны видны минимум ~700мс
  await new Promise((r) => setTimeout(r, 900));
  return { health: MOCK_HEALTH, users: MOCK_USERS };
}

export function AdminDashboard() {
  const [loading, setLoading] = React.useState(true);
  const [health, setHealth] = React.useState<ServerHealth | null>(null);
  const [users, setUsers] = React.useState<AdminUser[]>([]);

  const fetchData = React.useCallback(async (showToast = false) => {
    setLoading(true);
    try {
      const data = await loadDashboard();
      setHealth(data.health);
      setUsers(data.users);
      if (showToast) toast.success("Данные сервера обновлены");
    } catch {
      toast.error("Ошибка: не удалось загрузить данные");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void fetchData(false);
  }, [fetchData]);

  const { run: refresh, pending } = useAsyncAction(async () => {
    await fetchData(true);
  });

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Мониторинг VPS
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Здоровье сервера и последние регистрации экосистемы
          </p>
        </div>
        <Button
          variant="outline"
          loading={pending}
          disabled={pending || loading}
          onClick={() => void refresh()}
        >
          <RefreshCw className="h-4 w-4" />
          Обновить
        </Button>
      </div>

      {loading || !health ? <HealthCardsSkeleton /> : <HealthCards health={health} />}

      {loading ? <UsersTableSkeleton /> : <UsersTable users={users} />}
    </div>
  );
}
