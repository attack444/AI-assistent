"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { clearToken } from "@/lib/api";

const LINKS = [
  { href: "/overview", label: "Обзор" },
  { href: "/chat", label: "Чат" },
  { href: "/files", label: "Файлы" },
  { href: "/sites", label: "Сайты" },
  { href: "/health", label: "Здоровье" },
  { href: "/advisor", label: "Советник" },
  { href: "/agents", label: "Агенты" },
  { href: "/kb", label: "База знаний" },
  { href: "/feedback", label: "Обратная связь" },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();

  return (
    <aside className="sidebar">
      <Link href="/" className="brand">
        AI Helper
        <span>панель сервера</span>
      </Link>
      <nav className="nav">
        {LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className={pathname.startsWith(link.href) ? "active" : undefined}
          >
            {link.label}
          </Link>
        ))}
      </nav>
      <button
        className="btn ghost small"
        type="button"
        style={{ alignSelf: "flex-start" }}
        onClick={() => {
          clearToken();
          router.push("/login");
        }}
      >
        Выйти
      </button>
      <p className="muted" style={{ marginTop: "auto", fontSize: "0.85rem" }}>
        AI Helper + NeoBrain + 5MB2 — 2 слоя, 2 домена.{" "}
        <Link href="/studio" style={{ color: "var(--accent)" }}>
          Studio
        </Link>{" "}
        — клиентский IDE.
      </p>
    </aside>
  );
}
