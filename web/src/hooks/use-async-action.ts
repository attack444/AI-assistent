import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

type ToastMessage<TResult> = string | ((result: TResult) => string)
type ErrorMessage = string | ((error: unknown) => string)

export type UseAsyncActionOptions<TResult> = {
  /** Toast shown when the action resolves. Pass `null` to stay silent. */
  successMessage?: ToastMessage<TResult> | null
  successDescription?: ToastMessage<TResult>
  /** Toast shown when the action throws. Pass `null` to handle errors yourself. */
  errorMessage?: ErrorMessage | null
  onSuccess?: (result: TResult) => void
  onError?: (error: unknown) => void
}

function resolveMessage<TValue>(
  message: string | ((value: TValue) => string) | undefined | null,
  value: TValue,
): string | undefined {
  if (message == null) return undefined
  return typeof message === 'function' ? message(value) : message
}

/**
 * Wraps an async handler so a button can never fire it twice: while the
 * promise is in flight `pending` stays true, and repeated calls are dropped
 * instead of queued. Success and failure both surface as a toast.
 */
export function useAsyncAction<TArgs extends unknown[], TResult>(
  action: (...args: TArgs) => Promise<TResult>,
  options: UseAsyncActionOptions<TResult> = {},
) {
  const [pending, setPending] = useState(false)
  // A ref, not the state value: two clicks inside one tick would both read
  // the stale `false` from state before React re-renders.
  const inFlight = useRef(false)
  const mounted = useRef(true)
  const optionsRef = useRef(options)
  const actionRef = useRef(action)

  optionsRef.current = options
  actionRef.current = action

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const run = useCallback(async (...args: TArgs): Promise<TResult | undefined> => {
    if (inFlight.current) return undefined

    inFlight.current = true
    setPending(true)

    const {
      successMessage,
      successDescription,
      errorMessage = (error: unknown) =>
        error instanceof Error ? error.message : 'Неизвестная ошибка',
      onSuccess,
      onError,
    } = optionsRef.current

    try {
      const result = await actionRef.current(...args)
      const title = resolveMessage(successMessage, result)
      if (title) {
        toast.success(title, { description: resolveMessage(successDescription, result) })
      }
      onSuccess?.(result)
      return result
    } catch (error) {
      const title = resolveMessage(errorMessage, error)
      if (title) toast.error(title)
      onError?.(error)
      return undefined
    } finally {
      inFlight.current = false
      if (mounted.current) setPending(false)
    }
  }, [])

  return { run, pending }
}
