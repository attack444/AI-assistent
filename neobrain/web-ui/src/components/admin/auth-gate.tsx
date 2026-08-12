"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchMe, type AuthUser, ApiError } from "@/lib/api";

/**
 * Защита админки: ждём /api/auth/me, пускаем только role=admin.
 * В DEV можно обойти через NEXT_PUBLIC_ADMIN_DEV_BYPASS=1.
 */
export function AdminAuthGate({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<AuthUser | null | undefined>(undefined);
  const bypass =
    process.env.NEXT_PUBLIC_ADMIN_DEV_BYPASS === "1" ||
    process.env.NODE_ENV === "development";

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      const me = await fetchMe();
      if (cancelled) return;
      setUser(me);
      if (!me && !bypass) {
        toast.error("Нужен вход администратора");
      } else if (me && me.role !== "admin" && !bypass) {
        toast.error("Нет прав: только роль admin");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bypass]);

  if (user === undefined) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-3">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    );
  }

  const allowed = user?.role === "admin" || (bypass && !user);
  // В development без сессии пускаем с предупреждением (удобно для вёрстки).
  const devGuest = bypass && !user;

  const loginHref = `${process.env.NEXT_PUBLIC_WEB_ORIGIN || ""}/neobrain/login`;

  if (!allowed && !devGuest) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
          NB
        </div>
        <h1 className="text-xl font-semibold">Доступ только для admin</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          Войдите в NeoBrain под аккаунтом администратора. API и UI на одном
          домене — SSO-кука подхватится автоматически.
        </p>
        <Button asChild>
          <a href={loginHref}>Войти</a>
        </Button>
      </div>
    );
  }

  return (
    <>
      {devGuest ? (
        <div className="border-b border-warning/40 bg-warning/10 px-4 py-2 text-center text-xs text-warning">
          Dev-режим: сессии admin нет — данные могут быть из моков при ошибке
          API
        </div>
      ) : null}
      {children}
    </>
  );
}

export function isUnauthorized(err: unknown) {
  return err instanceof ApiError && (err.status === 401 || err.status === 403);
}
