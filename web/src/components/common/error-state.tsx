import { RefreshCw, TriangleAlert } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useAsyncAction } from '@/hooks/use-async-action'
import { cn } from '@/lib/utils'

export function ErrorState({
  title = 'Не удалось загрузить данные',
  description,
  onRetry,
  className,
}: {
  title?: string
  description?: string
  onRetry?: () => Promise<void> | void
  className?: string
}) {
  const retry = useAsyncAction(
    async () => {
      await onRetry?.()
    },
    { successMessage: 'Данные обновлены', errorMessage: 'Повтор не удался' },
  )

  return (
    <div
      role="alert"
      className={cn(
        'border-destructive/35 bg-destructive/5 flex flex-col items-center gap-3 rounded-lg border border-dashed px-4 py-10 text-center',
        className,
      )}
    >
      <span className="bg-destructive/12 text-destructive grid size-10 place-items-center rounded-full">
        <TriangleAlert className="size-5" />
      </span>
      <div className="space-y-1">
        <p className="text-sm font-medium">{title}</p>
        {description ? <p className="text-muted-foreground text-sm">{description}</p> : null}
      </div>
      {onRetry ? (
        <Button variant="outline" size="sm" loading={retry.pending} onClick={() => void retry.run()}>
          {retry.pending ? null : <RefreshCw />}
          Повторить
        </Button>
      ) : null}
    </div>
  )
}
