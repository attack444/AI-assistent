import { NavLink } from 'react-router-dom'
import { Code2, LogOut, Sparkles } from 'lucide-react'

import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { adminNavItems } from './admin-nav'
import { cn } from '@/lib/utils'

function NavItems({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className="flex flex-col gap-1" aria-label="Разделы админки">
      {adminNavItems.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              'text-muted-foreground hover:bg-accent hover:text-foreground',
              isActive && 'bg-accent text-foreground',
            )
          }
        >
          {({ isActive }) => (
            <>
              <span
                aria-hidden
                className={cn(
                  'bg-primary absolute top-1/2 left-0 h-4 w-0.5 -translate-y-1/2 rounded-full opacity-0 transition-opacity',
                  isActive && 'opacity-100',
                )}
              />
              <item.icon className={cn('size-4 shrink-0', isActive && 'text-primary')} />
              <span className="truncate">{item.label}</span>
              {item.badge ? (
                <Badge variant="secondary" className="ml-auto tabular-nums">
                  {item.badge}
                </Badge>
              ) : null}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

export function AdminSidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="scrollbar-thin flex h-full flex-col gap-4 overflow-y-auto p-3">
      <NavLink
        to="/"
        onClick={onNavigate}
        className="hover:bg-accent flex items-center gap-3 rounded-lg px-2 py-2 transition-colors"
      >
        <span className="from-brand-from to-brand-to grid size-9 shrink-0 place-items-center rounded-lg bg-linear-to-br text-white shadow-sm">
          <Sparkles className="size-4.5" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold tracking-tight">
            Neobrain Console
          </span>
          <span className="text-muted-foreground block truncate text-xs">
            Единая панель экосистемы
          </span>
        </span>
      </NavLink>

      <Separator />

      <NavItems onNavigate={onNavigate} />

      <div className="mt-auto flex flex-col gap-3">
        <div className="bg-surface rounded-lg border p-3">
          <p className="text-xs font-medium">ИИ-среда разработки</p>
          <p className="text-muted-foreground mt-1 text-xs">
            Редактор, агент и превью-деплой в одном окне.
          </p>
          <Button asChild size="sm" variant="outline" className="mt-3 w-full">
            <NavLink to="/ide" onClick={onNavigate}>
              <Code2 />
              Открыть IDE
            </NavLink>
          </Button>
        </div>

        <Separator />

        <div className="flex items-center gap-3 px-1 pb-1">
          <Avatar>
            <AvatarFallback>ОС</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">Ольга Селезнёва</p>
            <p className="text-muted-foreground truncate text-xs">root · neobrain.site</p>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Выйти"
            className="text-muted-foreground hover:text-foreground"
          >
            <LogOut />
          </Button>
        </div>
      </div>
    </div>
  )
}
