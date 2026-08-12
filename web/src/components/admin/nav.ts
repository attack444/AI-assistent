import {
  ActivityIcon,
  Gamepad2Icon,
  ScrollTextIcon,
  SettingsIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  description: string;
  /** Highlights the item only on an exact URL match (used for the index page). */
  exact?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  {
    href: "/admin",
    label: "Мониторинг VPS",
    icon: ActivityIcon,
    description: "Здоровье сервера и последние регистрации",
    exact: true,
  },
  {
    href: "/admin/users",
    label: "Пользователи Neobrain",
    icon: UsersIcon,
    description: "Подписки, тарифы и расход токенов",
  },
  {
    href: "/admin/5mb2",
    label: "Управление 5mb2.ru",
    icon: Gamepad2Icon,
    description: "Анонсы, релизы и патчи студии игр",
  },
  {
    href: "/admin/logs",
    label: "Логи ИИ",
    icon: ScrollTextIcon,
    description: "Запросы к моделям, стоимость и ошибки",
  },
  {
    href: "/admin/settings",
    label: "Настройки",
    icon: SettingsIcon,
    description: "Хост, лимиты и уведомления",
  },
];

export function isNavItemActive(item: NavItem, pathname: string) {
  return item.exact ? pathname === item.href : pathname.startsWith(item.href);
}
