import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Cpu, HardDrive, Loader2, MemoryStick, RefreshCw } from "lucide-react";

import { HealthCard } from "@/components/admin/health-card";
import { UsersTable } from "@/components/admin/users-table";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAsyncAction } from "@/hooks/use-async-action";
import {
  fetchRecentUsers,
  fetchServerHealth,
  type RegisteredUser,
  type ServerHealth,
} from "@/lib/mock-data";

export function AdminDashboardPage() {
  const [health, setHealth] = useState<ServerHealth | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [users, setUsers] = useState<RegisteredUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);

  async function loadAll() {
    setHealthLoading(true);
    setUsersLoading(true);
    const [healthData, usersData] = await Promise.all([
      fetchServerHealth(),
      fetchRecentUsers(),
    ]);
    setHealth(healthData);
    setHealthLoading(false);
    setUsers(usersData);
    setUsersLoading(false);
  }

  useEffect(() => {
    loadAll();
  }, []);

  // Защита от двойного клика: пока идёт обновление, кнопка выключена
  // и показывает спиннер, повторные клики игнорируются.
  const { run: handleRefresh, isPending: isRefreshing } = useAsyncAction(
    async () => {
      await loadAll();
      toast.success("Данные обновлены", {
        description: "Показатели сервера и список пользователей актуальны.",
      });
    },
  );

  const { run: handleRestart, isPending: isRestarting } = useAsyncAction(
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 1600));
      toast.success("Команда на перезагрузку отправлена", {
        description: "VPS будет перезапущен в течение 30 секунд.",
      });
    },
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold sm:text-xl">
            Мониторинг VPS
          </h2>
          <p className="text-sm text-muted-foreground">
            Состояние сервера в реальном времени и последние регистрации.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={() => handleRefresh()}
            disabled={isRefreshing}
          >
            {isRefreshing ? (
              <Loader2 className="animate-spin" />
            ) : (
              <RefreshCw />
            )}
            Обновить
          </Button>
          <Button
            variant="destructive"
            onClick={() => handleRestart()}
            disabled={isRestarting}
          >
            {isRestarting && <Loader2 className="animate-spin" />}
            Перезагрузить сервер
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <HealthCard
          title="Загрузка CPU"
          icon={Cpu}
          isLoading={healthLoading}
          value={`${health?.cpuPercent ?? 0}%`}
          progressValue={health?.cpuPercent ?? 0}
          tone={(health?.cpuPercent ?? 0) > 80 ? "destructive" : "default"}
          helperText="4 vCPU · нагрузка за последнюю минуту"
        />
        <HealthCard
          title="Свободно RAM"
          icon={MemoryStick}
          isLoading={healthLoading}
          value={`${health?.ramFreeGb ?? 0} Гб`}
          progressValue={
            health ? 100 - (health.ramFreeGb / health.ramTotalGb) * 100 : 0
          }
          helperText={`из ${health?.ramTotalGb ?? 0} Гб установленной памяти`}
        />
        <HealthCard
          title="Место на диске"
          icon={HardDrive}
          isLoading={healthLoading}
          value={`${health?.diskFreePercent ?? 0}%`}
          progressValue={health?.diskFreePercent ?? 0}
          tone={
            (health?.diskFreePercent ?? 100) < 20 ? "warning" : "default"
          }
          helperText="свободно на основном разделе NVMe"
        />
      </div>

      <Card>
        <CardHeader className="flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base font-semibold text-foreground">
            Последние зарегистрированные пользователи
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            neobrain.site и 5mb2.ru · статус подписки
          </p>
        </CardHeader>
        <CardContent className="px-0 sm:px-5">
          {/* overflow-x-auto заложен внутрь <Table>: на iPhone таблица скроллится по горизонтали */}
          <UsersTable users={users} isLoading={usersLoading} />
        </CardContent>
      </Card>
    </div>
  );
}
