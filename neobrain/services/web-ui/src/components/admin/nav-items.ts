import {
  Activity,
  Bot,
  Gamepad2,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";

export type AdminNavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
};

export const adminNavItems: AdminNavItem[] = [
  { title: "Мониторинг VPS", href: "/admin", icon: Activity },
  { title: "Пользователи Neobrain", href: "/admin/users", icon: Users },
  { title: "Управление 5mb2.ru", href: "/admin/5mb2", icon: Gamepad2 },
  { title: "Логи ИИ", href: "/admin/ai-logs", icon: Bot },
  { title: "Настройки", href: "/admin/settings", icon: Settings },
];
