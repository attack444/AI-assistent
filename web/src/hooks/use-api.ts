"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface ApiState<T> {
  data: T | null;
  isLoading: boolean;
  error: string | null;
}

/**
 * Minimal GET helper: keeps `isLoading` true until the first payload arrives so
 * the caller can render skeletons, and drops responses from superseded requests.
 */
export function useApi<T>(url: string) {
  const [state, setState] = useState<ApiState<T>>({
    data: null,
    isLoading: true,
    error: null,
  });

  const requestId = useRef(0);

  const load = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      const id = ++requestId.current;
      if (!silent) setState((prev) => ({ ...prev, isLoading: true, error: null }));

      try {
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) {
          throw new Error(`Сервер ответил ${response.status}`);
        }
        const payload = (await response.json()) as T;
        if (id !== requestId.current) return;
        setState({ data: payload, isLoading: false, error: null });
      } catch (cause) {
        if (id !== requestId.current) return;
        setState((prev) => ({
          ...prev,
          isLoading: false,
          error: cause instanceof Error ? cause.message : "Не удалось загрузить данные",
        }));
      }
    },
    [url]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const mutate = useCallback((updater: (current: T | null) => T | null) => {
    setState((prev) => ({ ...prev, data: updater(prev.data) }));
  }, []);

  return { ...state, reload: load, mutate };
}
