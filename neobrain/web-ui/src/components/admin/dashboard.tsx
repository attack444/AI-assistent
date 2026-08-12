"use client";

import * as React from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { HealthCards, HealthCardsSkeleton } from "@/components/admin/health-cards";
import { UsersTable, UsersTableSkeleton } from "@/components/admin/users-table";
import { useAsyncAction } from "@/hooks/use-async-action";
import {
  fetchAdminUsers,
  fetchHealth,
  type AdminUser,
  type ServerHealth,
} from "@/lib/api";
import { isUnauthorized } from "@/components/admin/auth-gate";
import { MOCK_HEALTH, MOCK_USERS } from "@/lib/mock-data";

async function loadHealth(): Promise<{ health: ServerHealth; mock: boolean }> {
  try {
    return { health: await fetchHealth(), mock: false };
  } catch (err) {
    if (isUnauthorized(err)) throw err;
    return { health: MOCK_HEALTH, mock: true };
  }
}

async function loadUsers(): Promise<{ users: AdminUser[]; mock: boolean }> {
  try {
    return { users: await fetchAdminUsers(20), mock: false };
  } catch (err) {
    if (isUnauthorized(err)) throw err;
    // Эндпоинта может не быть на сервере — показываем демо-таблицу.
    return { users: MOCK_USERS, mock: true };
  }
}

async function loadDashboard(): Promise<{
  health: ServerHealth;
  users: AdminUser[];
  fromMock: boolean;
}> {
  const [h, u] = await Promise.all([loadHealth(), loadUsers()]);
  return { health: h.health, users: u.users, fromMock: h.mock || u.mock };
}

export function AdminDashboard() {
  const [loading, setLoading] = React.useState(true);
  const [health, setHealth] = React.useState<ServerHealth | null>(null);
  const [users, setUsers] = React.useState<AdminUser[]>([]);
  const [fromMock, setFromMock] = React.useState(false);

  const fetchData = React.useCallback(async (showToast = false) => {
    setLoading(true);
    try {
      const data = await loadDashboard();
      setHealth(data.health);
      setUsers(data.users);
      setFromMock(data.fromMock);
      if (showToast) {
        toast.success(
          data.fromMock
            ? "Показаны демо-данные (API недоступен)"
            : "Данные сервера обновлены"
        );
      } else if (data.fromMock) {
        toast.message("API недоступен — демо-данные");
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Ошибка: не удалось загрузить данные"
      );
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
            {fromMock ? " · демо" : ""}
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

      {loading || !health ? (
        <HealthCardsSkeleton />
      ) : (
        <HealthCards health={health} />
      )}

      {loading ? <UsersTableSkeleton /> : <UsersTable users={users} />}
    </div>
  );
}
