import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { getSystemHealth } from "@/api/admin"
import { AdminSidebar } from "@/components/admin/AdminSidebar"
import { HealthCards } from "@/components/admin/HealthCards"
import { UsersTable } from "@/components/admin/UsersTable"
import { useSiteVariant } from "@/hooks/useSiteVariant"
import type { AdminUser, SystemHealth } from "@/api/admin"
import { getRecentUsers } from "@/api/admin"

export function AdminPage() {
  useSiteVariant("admin")
  const [health, setHealth] = useState<SystemHealth | null>(null)
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loadingHealth, setLoadingHealth] = useState(true)
  const [loadingUsers, setLoadingUsers] = useState(true)

  const loadData = useCallback(async () => {
    setLoadingHealth(true)
    setLoadingUsers(true)
    try {
      const [h, u] = await Promise.all([getSystemHealth(), getRecentUsers()])
      setHealth(h)
      setUsers(u)
    } catch (err) {
      toast.error(`Ошибка загрузки: ${err instanceof Error ? err.message : "неизвестная"}`)
    } finally {
      setLoadingHealth(false)
      setLoadingUsers(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleNavigate = (id: string) => {
    if (id !== "monitoring") {
      toast.info(`Раздел «${id}» — в разработке`)
    }
  }

  return (
    <div className="flex min-h-svh w-full max-w-[100vw] overflow-x-hidden">
      <AdminSidebar activeId="monitoring" onNavigate={handleNavigate} />
      <main className="flex-1 min-w-0 overflow-x-hidden">
        <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
          <div>
            <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Мониторинг VPS</h1>
            <p className="text-sm text-muted-foreground">
              Состояние сервера и последние регистрации
            </p>
          </div>
          <HealthCards data={health} loading={loadingHealth} />
          <UsersTable users={users} loading={loadingUsers} />
        </div>
      </main>
    </div>
  )
}
