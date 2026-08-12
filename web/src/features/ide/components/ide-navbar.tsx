import { Link } from 'react-router-dom'
import { ArrowLeft, Container, Play, Rocket, Square } from 'lucide-react'

import { ModeToggle } from '@/components/theme/mode-toggle'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export function DockerStatus({
  running,
  pending,
  className,
}: {
  running: boolean
  pending: boolean
  className?: string
}) {
  return (
    <span
      data-testid="docker-status"
      data-state={running ? 'running' : 'stopped'}
      className={cn(
        'flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium',
        running
          ? 'border-success/35 bg-success/10 text-success'
          : 'border-destructive/35 bg-destructive/10 text-destructive',
        className,
      )}
    >
      <span className="relative flex size-2">
        {running && !pending ? (
          <span className="bg-success absolute inline-flex size-full animate-ping rounded-full opacity-60" />
        ) : null}
        <span
          className={cn(
            'relative inline-flex size-2 rounded-full',
            running ? 'bg-success' : 'bg-destructive',
          )}
        />
      </span>
      <Container className="size-3.5" />
      <span className="hidden sm:inline">
        Docker: {pending ? 'переключение…' : running ? 'запущен' : 'остановлен'}
      </span>
    </span>
  )
}

export function IdeNavbar({
  dockerRunning,
  dockerPending,
  onToggleDocker,
  deployPending,
  onDeploy,
}: {
  dockerRunning: boolean
  dockerPending: boolean
  onToggleDocker: () => void
  deployPending: boolean
  onDeploy: () => void
}) {
  return (
    <header className="bg-background/85 flex h-14 shrink-0 items-center gap-2 border-b px-2 backdrop-blur-md sm:px-4">
      <Button asChild variant="ghost" size="icon" aria-label="Назад в админку">
        <Link to="/admin">
          <ArrowLeft />
        </Link>
      </Button>

      <div className="hidden min-w-0 sm:block">
        <p className="truncate text-sm font-semibold tracking-tight">Neobrain IDE</p>
        <p className="text-muted-foreground truncate font-mono text-xs">neobrain.site · main</p>
      </div>

      <Separator orientation="vertical" className="mx-1 hidden h-6 sm:block" />

      <DockerStatus running={dockerRunning} pending={dockerPending} />

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            loading={dockerPending}
            onClick={onToggleDocker}
            aria-label={dockerRunning ? 'Остановить контейнер' : 'Запустить контейнер'}
          >
            {dockerPending ? null : dockerRunning ? <Square /> : <Play />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {dockerRunning ? 'Остановить контейнер' : 'Запустить контейнер'}
        </TooltipContent>
      </Tooltip>

      <div className="ml-auto flex items-center gap-2">
        <Button loading={deployPending} onClick={onDeploy} data-testid="deploy-button">
          {deployPending ? null : <Rocket />}
          <span className="hidden sm:inline">
            {deployPending ? 'Разворачиваем…' : 'Развернуть сайт для проверки'}
          </span>
          <span className="sm:hidden">{deployPending ? 'Деплой…' : 'Деплой'}</span>
        </Button>
        <ModeToggle />
      </div>
    </header>
  )
}
