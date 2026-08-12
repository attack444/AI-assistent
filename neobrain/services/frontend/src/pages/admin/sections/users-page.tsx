import { useEffect, useState } from "react";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAsyncAction } from "@/hooks/use-async-action";
import { recentUsers } from "@/data/mock-admin";
import {
  RecentUsersTable,
  RecentUsersTableSkeleton,
} from "@/pages/admin/components/recent-users-table";

export function UsersPage() {
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const timeout = setTimeout(() => setIsLoading(false), 1100);
    return () => clearTimeout(timeout);
  }, []);

  const neobrainUsers = recentUsers.filter((user) => user.site === "neobrain");

  const { run: invite, isPending } = useAsyncAction(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    toast.success("Приглашение отправлено на почту нового пользователя");
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Пользователи Neobrain
          </h1>
          <p className="text-sm text-muted-foreground">
            Клиенты SaaS-платформы, их тарифы и статус подписки.
          </p>
        </div>
        {/* disabled + спиннер на время запроса — защита от повторной отправки. */}
        <Button disabled={isPending} onClick={() => invite()}>
          {isPending ? <Loader2 className="animate-spin" /> : <UserPlus />}
          {isPending ? "Отправляем…" : "Пригласить пользователя"}
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Все клиенты</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <RecentUsersTableSkeleton rows={4} />
          ) : (
            <RecentUsersTable users={neobrainUsers} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
