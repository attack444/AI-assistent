import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

import { Button } from '@/components/ui/button'

export function NotFoundPage() {
  return (
    <div className="bg-background flex min-h-svh flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="text-muted-foreground font-mono text-sm">404</p>
      <h1 className="text-2xl font-semibold tracking-tight">Страница не найдена</h1>
      <p className="text-muted-foreground max-w-sm text-sm">
        Проверьте адрес или вернитесь в панель управления экосистемой.
      </p>
      <Button asChild variant="outline">
        <Link to="/">
          <ArrowLeft />
          На главную
        </Link>
      </Button>
    </div>
  )
}
