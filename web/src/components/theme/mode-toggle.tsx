import { Moon, Sun } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTheme } from './theme-context'
import { cn } from '@/lib/utils'

export function ModeToggle({ className }: { className?: string }) {
  const { resolvedMode, toggleMode } = useTheme()
  const nextLabel = resolvedMode === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleMode}
          aria-label={nextLabel}
          data-testid="mode-toggle"
          className={cn('text-muted-foreground hover:text-foreground', className)}
        >
          {resolvedMode === 'dark' ? <Sun /> : <Moon />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{nextLabel}</TooltipContent>
    </Tooltip>
  )
}
