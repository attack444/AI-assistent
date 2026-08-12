import { useLayoutEffect, useRef } from 'react'

/**
 * Grows a textarea with its content up to `maxRows`, then lets it scroll.
 */
export function useAutosizeTextarea(value: string, maxRows = 8) {
  const ref = useRef<HTMLTextAreaElement>(null)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return

    element.style.height = 'auto'
    const styles = window.getComputedStyle(element)
    const lineHeight = Number.parseFloat(styles.lineHeight) || 20
    const vertical =
      Number.parseFloat(styles.paddingTop) +
      Number.parseFloat(styles.paddingBottom) +
      Number.parseFloat(styles.borderTopWidth) +
      Number.parseFloat(styles.borderBottomWidth)
    const max = lineHeight * maxRows + vertical

    const next = Math.min(element.scrollHeight, max)
    element.style.height = `${next}px`
    element.style.overflowY = element.scrollHeight > max ? 'auto' : 'hidden'
  }, [value, maxRows])

  return ref
}
