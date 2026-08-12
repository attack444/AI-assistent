import { useCallback, useEffect, useRef, useState } from 'react'

export type QueryState<TData> = {
  data: TData | undefined
  /** True only for the very first load — that is when skeletons are shown. */
  loading: boolean
  /** True while a manual refresh replays an already-rendered screen. */
  refreshing: boolean
  error: Error | undefined
  refetch: () => Promise<void>
}

/**
 * Small data-fetching primitive: keeps `loading` separate from `refreshing`
 * so the first render can show skeletons while a refresh keeps the current
 * content in place.
 */
export function useQuery<TData>(fetcher: () => Promise<TData>, deps: unknown[] = []): QueryState<TData> {
  const [data, setData] = useState<TData>()
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<Error>()

  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher

  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const load = useCallback(async (isRefresh: boolean) => {
    if (isRefresh) setRefreshing(true)
    else setLoading(true)

    try {
      const result = await fetcherRef.current()
      if (!mounted.current) return
      setData(result)
      setError(undefined)
    } catch (cause) {
      if (!mounted.current) return
      setError(cause instanceof Error ? cause : new Error(String(cause)))
    } finally {
      if (mounted.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => {
    void load(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  const refetch = useCallback(() => load(true), [load])

  return { data, loading, refreshing, error, refetch }
}
