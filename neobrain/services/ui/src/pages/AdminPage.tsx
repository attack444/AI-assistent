import { Cpu, HardDrive, MemoryStick } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { LoadingButton } from "@/components/ui/loading-button";
import { useDelayedData } from "@/hooks/use-delayed-data";
import { MOCK_HEALTH, MOCK_USERS, type SubscriptionStatus } from "@/data/mock";
import { formatGb, cn } from "@/lib/utils";
import { useState } from "react";

function statusBadge(status: SubscriptionStatus) {
  switch (status) {
    case "active":
      return <Badge variant="success">Активна</Badge>;
    case "trial":
      return <Badge variant="default">Триал</Badge>;
    case "expired":
      return <Badge variant="destructive">Истекла</Badge>;
    default:
      return <Badge variant="secondary">Нет</Badge>;
  }
}

function HealthSkeleton() {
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
            <Skeleton className="h-3 w-40" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function UsersSkeleton() {
  return (
    <div className="space-y-3 p-4">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex gap-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

export function AdminDashboardPage() {
  const { data: health, loading: healthLoading } = useDelayedData(() => MOCK_HEALTH, 800);
  const { data: users, loading: usersLoading } = useDelayedData(() => MOCK_USERS, 1100);
  const [refreshing, setRefreshing] = useState(false);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await new Promise((r) => setTimeout(r, 900));
      toast.success("Показатели сервера обновлены");
    } catch {
      toast.error("Ошибка: не удалось обновить метрики");
    } finally {
      setRefreshing(false);
    }
  }

  const ramUsedPercent = health
    ? Math.round(((health.ramTotalGb - health.ramFreeGb) / health.ramTotalGb) * 100)
    : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Мониторинг VPS</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Здоровье сервера и последние регистрации
          </p>
        </div>
        <LoadingButton loading={refreshing} loadingText="Обновление…" onClick={handleRefresh}>
          Обновить
        </LoadingButton>
      </div>

      {healthLoading || !health ? (
        <HealthSkeleton />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle>Загрузка CPU</CardTitle>
              <Cpu className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold tracking-tight">{health.cpuPercent}%</p>
              <Progress
                className="mt-3"
                value={health.cpuPercent}
                indicatorClassName={cn(health.cpuPercent > 80 && "bg-destructive")}
              />
              <p className="mt-2 text-xs text-muted-foreground">Аптайм {health.uptimeHours} ч</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle>Свободно RAM</CardTitle>
              <MemoryStick className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold tracking-tight">{formatGb(health.ramFreeGb)}</p>
              <Progress className="mt-3" value={ramUsedPercent} />
              <p className="mt-2 text-xs text-muted-foreground">
                из {formatGb(health.ramTotalGb, 0)} · занято {ramUsedPercent}%
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle>Место на диске</CardTitle>
              <HardDrive className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold tracking-tight">{health.diskPercent}%</p>
              <Progress
                className="mt-3"
                value={health.diskPercent}
                indicatorClassName={cn(
                  health.diskPercent > 85 ? "bg-destructive" : health.diskPercent > 70 && "bg-warning"
                )}
              />
              <p className="mt-2 text-xs text-muted-foreground">использовано на /</p>
            </CardContent>
          </Card>
        </div>
      )}

      <section>
        <div className="mb-3">
          <h2 className="text-base font-semibold">Последние пользователи</h2>
          <p className="text-sm text-muted-foreground">Регистрации и статус подписки</p>
        </div>

        <Card className="overflow-hidden">
          {usersLoading || !users ? (
            <UsersSkeleton />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Имя</th>
                    <th className="px-4 py-3 font-medium">Email</th>
                    <th className="px-4 py-3 font-medium">Тариф</th>
                    <th className="px-4 py-3 font-medium">Подписка</th>
                    <th className="px-4 py-3 font-medium">Регистрация</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium">{u.name}</td>
                      <td className="px-4 py-3 text-muted-foreground">{u.email}</td>
                      <td className="px-4 py-3">{u.plan}</td>
                      <td className="px-4 py-3">{statusBadge(u.status)}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {new Date(u.registeredAt).toLocaleString("ru-RU", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}

export function AdminPlaceholderPage({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-xl font-semibold tracking-tight md:text-2xl">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{hint}</p>
      <Card className="mt-6 p-6">
        <p className="text-sm text-muted-foreground">
          Раздел готов к подключению API. Навигация и тема уже работают.
        </p>
      </Card>
    </div>
  );
}
