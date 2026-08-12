import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Bell, Menu, Search } from 'lucide-react'

import { ModeToggle } from '@/components/theme/mode-toggle'
import { useBrand } from '@/components/theme/use-brand'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { AdminSidebarContent } from './admin-sidebar'
import { adminPageTitles } from './admin-nav'

export function AdminLayout() {
  const { pathname } = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)

  // The 5mb2 section borrows the game brand accent; everything else stays
  // on the hosting-admin blue.
  useBrand(pathname.startsWith('/admin/5mb2') ? '5mb2' : 'core')

  useEffect(() => {
    setMobileOpen(false)
  }, [pathname])

  const page = adminPageTitles[pathname] ?? adminPageTitles['/admin']

  return (
    <div className="bg-background min-h-svh">
      <aside className="bg-surface fixed inset-y-0 left-0 z-40 hidden w-64 border-r md:block">
        <AdminSidebarContent />
      </aside>

      <div className="flex min-h-svh flex-col md:pl-64">
        <header className="bg-background/85 sticky top-0 z-30 border-b backdrop-blur-md">
          <div className="flex h-14 items-center gap-2 px-3 sm:px-4 md:px-6">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="md:hidden" aria-label="Открыть меню">
                  <Menu />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="p-0" showClose={false}>
                <SheetTitle className="sr-only">Навигация по админке</SheetTitle>
                <AdminSidebarContent onNavigate={() => setMobileOpen(false)} />
              </SheetContent>
            </Sheet>

            <div className="min-w-0 flex-1">
              <h1 className="truncate text-sm font-semibold tracking-tight sm:text-base">
                {page.title}
              </h1>
              <p className="text-muted-foreground hidden truncate text-xs sm:block">
                {page.description}
              </p>
            </div>

            <div className="relative hidden lg:block">
              <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
              <Input
                type="search"
                placeholder="Поиск по панели…"
                aria-label="Поиск по панели"
                className="w-56 pl-9"
              />
            </div>

            <Button
              variant="ghost"
              size="icon"
              aria-label="Уведомления"
              className="text-muted-foreground hover:text-foreground relative"
            >
              <Bell />
              <span className="bg-primary absolute top-2 right-2 size-1.5 rounded-full" />
            </Button>
            <ModeToggle />
          </div>
        </header>

        <main className="min-w-0 flex-1 p-3 sm:p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
