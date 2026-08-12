"use client";

import Link from "next/link";
import * as React from "react";
import { AdminSidebar } from "@/components/admin/sidebar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/ui/sonner";
import { delay } from "@/lib/mock-data";

export default function AdminGamesPage() {
  const [loading, setLoading] = React.useState(false);

  return (
    <div className="flex min-h-screen bg-background">
      <AdminSidebar />
      <main className="flex min-w-0 flex-1 flex-col p-4 md:p-6">
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="text-base font-semibold text-foreground">
              Управление 5mb2.ru
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Публикация релизов, новостей и модерация контента игровой студии.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                loading={loading}
                disabled={loading}
                onClick={async () => {
                  setLoading(true);
                  try {
                    await delay(900);
                    toast.success("Новость успешно опубликована!");
                  } catch {
                    toast.error("Ошибка: публикация не удалась");
                  } finally {
                    setLoading(false);
                  }
                }}
              >
                Опубликовать новость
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
