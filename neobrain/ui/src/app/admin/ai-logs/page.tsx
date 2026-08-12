"use client";

import Link from "next/link";
import * as React from "react";
import { AdminSidebar } from "@/components/admin/sidebar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/sonner";
import { delay } from "@/lib/mock-data";

export default function AdminAiLogsPage() {
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [logs, setLogs] = React.useState<string[]>([]);

  React.useEffect(() => {
    void (async () => {
      await delay(1000);
      setLogs([
        "2026-08-12 09:12 agent.run project=demo tokens=1840 cost=1.24₽",
        "2026-08-12 09:08 seo.audit urls=12 cache=hit",
        "2026-08-12 08:55 agent.quote model=deepseek ok",
      ]);
      setLoading(false);
    })();
  }, []);

  return (
    <div className="flex min-h-screen bg-background">
      <AdminSidebar />
      <main className="flex min-w-0 flex-1 flex-col gap-4 p-4 md:p-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base font-semibold text-foreground">
              Логи ИИ
            </CardTitle>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                loading={refreshing}
                disabled={loading || refreshing}
                onClick={async () => {
                  setRefreshing(true);
                  try {
                    await delay(700);
                    toast.success("Логи обновлены");
                  } finally {
                    setRefreshing(false);
                  }
                }}
              >
                Обновить
              </Button>
              <Button asChild size="sm" variant="ghost">
                <Link href="/admin">Назад</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-5/6" />
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs leading-6">
                {logs.map((line) => (
                  <div key={line} className="whitespace-nowrap">
                    {line}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
