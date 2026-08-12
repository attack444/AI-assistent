import { ExternalLink } from "lucide-react"
import { LoadingButton } from "@/components/common/LoadingButton"
import { ThemeToggle } from "@/components/layout/ThemeToggle"
import { cn } from "@/lib/utils"

interface IdeNavbarProps {
  dockerRunning: boolean
  onDeploy?: () => void
  deployLoading?: boolean
}

export function IdeNavbar({ dockerRunning, onDeploy, deployLoading }: IdeNavbarProps) {
  return (
    <header className="flex items-center justify-between gap-2 border-b border-border bg-background px-3 py-2 md:px-4">
      <div className="flex items-center gap-2 min-w-0">
        <span className="font-semibold text-sm truncate">NeoBrain IDE</span>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium shrink-0",
            dockerRunning ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"
          )}
        >
          <span
            className={cn(
              "size-2 rounded-full",
              dockerRunning ? "bg-success animate-pulse" : "bg-destructive"
            )}
          />
          Docker {dockerRunning ? "запущен" : "остановлен"}
        </span>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <LoadingButton
          variant="outline"
          size="sm"
          loading={deployLoading}
          loadingText="Развёртывание..."
          onClick={onDeploy}
          className="hidden sm:inline-flex"
        >
          <ExternalLink className="size-4" />
          Развернуть сайт для проверки
        </LoadingButton>
        <LoadingButton
          variant="outline"
          size="icon"
          loading={deployLoading}
          onClick={onDeploy}
          className="sm:hidden"
          aria-label="Развернуть"
        >
          <ExternalLink className="size-4" />
        </LoadingButton>
        <ThemeToggle />
      </div>
    </header>
  )
}
