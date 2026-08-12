import { Gamepad2, ScrollText, Server, Settings, Users, type LucideIcon } from 'lucide-react'

export type AdminNavItem = {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
  badge?: string
}

export const adminNavItems: AdminNavItem[] = [
  { to: '/admin', label: 'Мониторинг VPS', icon: Server, end: true },
  { to: '/admin/users', label: 'Пользователи Neobrain', icon: Users, badge: '7' },
  { to: '/admin/5mb2', label: 'Управление 5mb2.ru', icon: Gamepad2 },
  { to: '/admin/ai-logs', label: 'Логи ИИ', icon: ScrollText, badge: '1' },
  { to: '/admin/settings', label: 'Настройки', icon: Settings },
]

export const adminPageTitles: Record<string, { title: string; description: string }> = {
  '/admin': {
    title: 'Мониторинг VPS',
    description: 'Состояние сервера и последние регистрации в реальном времени',
  },
  '/admin/users': {
    title: 'Пользователи Neobrain',
    description: 'Подписки, тарифы и активность клиентов SaaS',
  },
  '/admin/5mb2': {
    title: 'Управление 5mb2.ru',
    description: 'Публикации, релизы и синхронизация с WordPress',
  },
  '/admin/ai-logs': {
    title: 'Логи ИИ',
    description: 'Запросы к моделям, токены и стоимость в рублях',
  },
  '/admin/settings': {
    title: 'Настройки',
    description: 'Оформление, уведомления и параметры инфраструктуры',
  },
}
