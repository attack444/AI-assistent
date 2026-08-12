import {
  Activity,
  Bot,
  FileText,
  Gamepad2,
  Menu,
  Monitor,
  Settings,
  Users,
  X,
} from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/layout/ThemeToggle"
import { cn } from "@/lib/utils"

const NAV_ITEMS = [
  { id: "monitoring", label: "Мониторинг VPS", icon: Monitor },
  { id: "neobrain-users", label: "Пользователи Neobrain", icon: Users },
  { id: "5mb2", label: "Управление 5mb2.ru", icon: Gamepad2 },
  { id: "ai-logs", label: "Логи ИИ", icon: Bot },
  { id: "settings", label: "Настройки", icon: Settings },
] as const

interface AdminSidebarProps {
  activeId?: string
  onNavigate?: (id: string) => void
}

export function AdminSidebar({ activeId = "monitoring", onNavigate }: AdminSidebarProps) {
  const [mobileOpen, setMobileOpen] = useState(false)

  const nav = (
  <nav className="flex flex-col gap-1 p-3">
    {NAV_ITEMS.map((item) => {
      const Icon = item.icon
      const active = item.id === activeId
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => {
            onNavigate?.(item.id)
            setMobileOpen(false)
          }}
          className={cn(
            "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
            active
              ? "bg-sidebar-accent text-foreground"
              : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
          )}
        >
          <Icon className="size-4 shrink-0" />
          <span className="truncate">{item.label}</span>
        </button>
      )
    })}
  </nav>
)

  return (
    <>
      <div className="flex items-center justify-between border-b border-sidebar-border bg-sidebar p-3 md:hidden">
        <div className="flex items-center gap-2 font-semibold">
          <Activity className="size-5 text-primary" />
          <span>Хостинг-Админка</span>
        </div>
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <Button variant="ghost" size="icon" onClick={() => setMobileOpen(true)} aria-label="Меню">
            <Menu />
          </Button>
        </div>
      </div>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-background/80 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
            aria-label="Закрыть"
          />
          <aside className="absolute left-0 top-0 flex h-full w-[min(100%,280px)] flex-col border-r border-sidebar-border bg-sidebar shadow-xl">
            <div className="flex items-center justify-between border-b border-sidebar-border p-3">
              <span className="font-semibold">Меню</span>
              <Button variant="ghost" size="icon" onClick={() => setMobileOpen(false)}>
                <X />
              </Button>
            </div>
            {nav}
          </aside>
        </div>
      )}

      <aside className="hidden w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex">
        <div className="flex items-center justify-between border-b border-sidebar-border p-4">
          <div className="flex items-center gap-2 font-semibold">
            <Activity className="size-5 text-primary" />
            <span>Хостинг-Админка</span>
          </div>
          <ThemeToggle />
        </div>
        {nav}
        <div className="mt-auto p-4 text-xs text-muted-foreground">
          <FileText className="mb-1 size-4" />
          neobrain.site · 5mb2.ru
        </div>
      </aside>
    </>
  )
}
