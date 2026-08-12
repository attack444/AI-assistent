import { X } from 'lucide-react'

import { cn } from '@/lib/utils'

export type OpenTab = {
  path: string
  name: string
  dirty: boolean
}

export function EditorTabs({
  tabs,
  activePath,
  onSelect,
  onClose,
}: {
  tabs: OpenTab[]
  activePath: string | undefined
  onSelect: (path: string) => void
  onClose: (path: string) => void
}) {
  return (
    <div
      role="tablist"
      aria-label="Открытые файлы"
      className="scrollbar-thin bg-surface flex h-9 shrink-0 items-stretch overflow-x-auto border-b"
    >
      {tabs.map((tab) => {
        const isActive = tab.path === activePath
        return (
          <div
            key={tab.path}
            role="tab"
            aria-selected={isActive}
            className={cn(
              'group relative flex shrink-0 items-center gap-2 border-r pr-1 pl-3 text-sm transition-colors',
              isActive
                ? 'bg-background text-foreground'
                : 'text-muted-foreground hover:text-foreground hover:bg-accent/60',
            )}
          >
            <button
              type="button"
              onClick={() => onSelect(tab.path)}
              className="max-w-[10rem] truncate py-1.5 outline-none"
            >
              {tab.name}
              {tab.dirty ? <span className="text-primary ml-1">•</span> : null}
            </button>
            <button
              type="button"
              onClick={() => onClose(tab.path)}
              aria-label={`Закрыть ${tab.name}`}
              className="text-muted-foreground hover:bg-muted hover:text-foreground rounded p-0.5 opacity-60 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
            >
              <X className="size-3.5" />
            </button>
            {isActive ? (
              <span className="bg-primary absolute inset-x-0 top-0 h-0.5" aria-hidden />
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
