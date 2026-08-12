"use client";

import * as React from "react";

/**
 * Защита от двойного клика: пока async-действие выполняется,
 * кнопка disabled + loading.
 */
export function useAsyncAction<TArgs extends unknown[], TResult>(
  action: (...args: TArgs) => Promise<TResult>
) {
  const [pending, setPending] = React.useState(false);
  const lock = React.useRef(false);

  const run = React.useCallback(
    async (...args: TArgs) => {
      if (lock.current) return undefined;
      lock.current = true;
      setPending(true);
      try {
        return await action(...args);
      } finally {
        lock.current = false;
        setPending(false);
      }
    },
    [action]
  );

  return { run, pending };
}
