"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

type Message<T> = string | ((value: T) => string);

interface AsyncActionOptions<R> {
  /** Shown as a loading toast for as long as the action runs. */
  pending?: string;
  success?: Message<R>;
  error?: Message<unknown>;
}

function resolve<T>(message: Message<T> | undefined, value: T) {
  if (!message) return undefined;
  return typeof message === "function" ? message(value) : message;
}

/**
 * Runs an async action at most once at a time and reports the outcome as a
 * toast. `isPending` is meant to be forwarded straight to a button's disabled
 * state; the internal ref additionally swallows repeat clicks that land in the
 * same tick, before React has re-rendered with the new state.
 */
export function useAsyncAction<Args extends unknown[], R>(
  action: (...args: Args) => Promise<R>,
  options: AsyncActionOptions<R> = {}
) {
  const [isPending, setIsPending] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(
    async (...args: Args): Promise<R | undefined> => {
      if (inFlight.current) return undefined;

      inFlight.current = true;
      setIsPending(true);

      const toastId = options.pending ? toast.loading(options.pending) : undefined;

      try {
        const result = await action(...args);
        const successText = resolve(options.success, result);
        if (successText) toast.success(successText, { id: toastId });
        else if (toastId !== undefined) toast.dismiss(toastId);
        return result;
      } catch (cause) {
        const fallback =
          cause instanceof Error ? cause.message : "Неизвестная ошибка";
        toast.error(resolve(options.error, cause) ?? fallback, { id: toastId });
        return undefined;
      } finally {
        inFlight.current = false;
        if (mounted.current) setIsPending(false);
      }
    },
    // `options` is read fresh on every call, so only `action` needs tracking.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [action]
  );

  return { run, isPending };
}
