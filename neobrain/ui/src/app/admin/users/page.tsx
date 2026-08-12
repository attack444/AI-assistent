"use client";

import Link from "next/link";
import { AdminSidebar } from "@/components/admin/sidebar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/ui/sonner";
import * as React from "react";
import { delay } from "@/lib/mock-data";

function AdminSection({
  title,
  description,
  actionLabel,
  successMessage,
}: {
  title: string;
  description: string;
  actionLabel: string;
  successMessage: string;
}) {
  const [loading, setLoading] = React.useState(false);

  return (
    <div className="flex min-h-screen bg-background">
      <AdminSidebar />
      <main className="flex min-w-0 flex-1 flex-col p-4 md:p-6">
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="text-base font-semibold text-foreground">
              {title}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">{description}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                loading={loading}
                disabled={loading}
                onClick={async () => {
                  setLoading(true);
                  try {
                    await delay(800);
                    toast.success(successMessage);
                  } catch {
                    toast.error("Ошибка: действие не выполнено");
                  } finally {
                    setLoading(false);
                  }
                }}
              >
                {actionLabel}
              </Button>
              <Button asChild variant="outline">
                <Link href="/admin">К мониторингу</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

export default function AdminUsersPage() {
  return (
    <AdminSection
      title="Пользователи Neobrain"
      description="Управление аккаунтами SaaS, ролями и квотами токенов."
      actionLabel="Синхронизировать пользователей"
      successMessage="Список пользователей обновлён"
    />
  );
}
