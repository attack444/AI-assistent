import type * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * Pulsing grey placeholder shown while data is in flight, so the layout
 * never jumps once the real content arrives.
 */
function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden
      className={cn('bg-muted animate-pulse rounded-md', className)}
      {...props}
    />
  )
}

export { Skeleton }
