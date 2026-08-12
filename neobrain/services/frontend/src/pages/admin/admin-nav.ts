import { Activity, Bot, Gamepad2, Settings, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type AdminNavItem = {
  title: string;
  url: string;
  icon: LucideIcon;
  end?: boolean;
};

export const adminNavItems: AdminNavItem[] = [
  { title: "Мониторинг VPS", url: "/admin", icon: Activity, end: true },
  { title: "Пользователи Neobrain", url: "/admin/users", icon: Users },
  { title: "Управление 5mb2.ru", url: "/admin/5mb2", icon: Gamepad2 },
  { title: "Логи ИИ", url: "/admin/ai-logs", icon: Bot },
  { title: "Настройки", url: "/admin/settings", icon: Settings },
];
