"use client";

import Link from "next/link";
import * as React from "react";
import { AdminSidebar } from "@/components/admin/sidebar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";
import { delay } from "@/lib/mock-data";

export default function AdminSettingsPage() {
  const [saving, setSaving] = React.useState(false);
  const [domain, setDomain] = React.useState("neobrain.site");

  return (
    <div className="flex min-h-screen bg-background">
      <AdminSidebar />
      <main className="flex min-w-0 flex-1 flex-col p-4 md:p-6">
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="text-base font-semibold text-foreground">
              Настройки
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="block space-y-2 text-sm">
              <span className="text-muted-foreground">Основной домен</span>
              <Input
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                disabled={saving}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                loading={saving}
                disabled={saving || !domain.trim()}
                onClick={async () => {
                  setSaving(true);
                  try {
                    await delay(800);
                    toast.success("Настройки сохранены");
                  } catch {
                    toast.error("Ошибка: не удалось сохранить");
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                Сохранить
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
