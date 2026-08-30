"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { checkAuth, getStatus, login, setToken } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [misconfigured, setMisconfigured] = useState(false);

  // Если панель уже открыта с валидным токеном — сразу в панель.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const status = await getStatus();
        if (!status.auth_required) {
          if (!cancelled) setMisconfigured(true);
          return;
        }
        const check = await checkAuth();
        if (!cancelled && check.ok) router.replace("/files");
      } catch {
        /* API недоступен — остаёмся на форме */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await login(password);
      setToken(res.token || "open");
      router.push("/files");
    } catch (err) {
      setError((err as Error).message || "Ошибка входа");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="hero-home">
      <div className="panel hero-card" style={{ maxWidth: 420 }}>
        <div className="brand">
          NeoBrain Panel
          <span>вход в панель</span>
        </div>
        <h1>Пароль сервера</h1>
        <p>
          {misconfigured
            ? "PANEL_PASSWORD не задан — панель работает без пароля (ALLOW_INSECURE_NO_AUTH)."
            : "Тот же, что в `PANEL_PASSWORD` в файле `.env` на VPS."}
        </p>
        {error ? <div className="error-banner">{error}</div> : null}
        <form onSubmit={onSubmit} style={{ display: "grid", gap: 12 }}>
          <input
            className="input"
            type="password"
            autoFocus
            placeholder="Пароль"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (error) setError("");
            }}
          />
          <button className="btn" type="submit" disabled={busy || (!misconfigured && !password)}>
            {busy ? "…" : "Войти"}
          </button>
        </form>
      </div>
    </main>
  );
}
