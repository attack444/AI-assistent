"use client";

import { useEffect, useState } from "react";

// Общая тема с neobrain.site: тот же куки nb_theme_neobrain, те же 3 варианта
// (см. neobrain-web/src/public/neobrain/js/common.js). Плавающая кнопка внизу
// слева, не мешает сайдбару панели и работает на /login и /studio тоже.
const THEMES = [
  { value: "default", label: "Тёмная", color: "#818cf8" },
  { value: "nb-light", label: "Светлая", color: "#4f46e5" },
  { value: "nb-violet", label: "Фиолетовая", color: "#c084fc" },
];

function setCookie(name: string, value: string, days: number) {
  const expires = new Date(Date.now() + days * 864e5).toUTCString();
  document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax`;
}

export function ThemeSwitch() {
  const [current, setCurrent] = useState("default");

  useEffect(() => {
    const value = document.documentElement.getAttribute("data-theme") || "default";
    setCurrent(value);
  }, []);

  function apply(value: string) {
    if (value === "default") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", value);
    setCookie("nb_theme_neobrain", value, 365);
    setCurrent(value);
  }

  return (
    <div
      role="group"
      aria-label="Выбор темы оформления"
      style={{
        position: "fixed",
        left: 16,
        bottom: 16,
        zIndex: 50,
        display: "flex",
        gap: 4,
        alignItems: "center",
        padding: 4,
        borderRadius: 20,
        border: "1px solid var(--line)",
        background: "var(--panel-solid)",
        boxShadow: "var(--shadow)",
      }}
    >
      {THEMES.map((t) => (
        <button
          key={t.value}
          type="button"
          title={t.label}
          aria-pressed={current === t.value}
          onClick={() => apply(t.value)}
          style={{
            width: 20,
            height: 20,
            borderRadius: "50%",
            padding: 0,
            background: t.color,
            border: current === t.value ? "2px solid var(--ink)" : "2px solid transparent",
            cursor: "pointer",
          }}
        />
      ))}
    </div>
  );
}
