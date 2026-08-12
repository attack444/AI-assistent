import { useCallback, useRef, useState } from "react";

/**
 * Защита от двойного клика для любых форм отправки (оплата, создание
 * поста, запрос к ИИ). Пока промис не завершился, повторные вызовы
 * игнорируются, а `isPending` включает `disabled` + иконку-спиннер
 * на кнопке.
 */
export function useAsyncAction<Args extends unknown[]>(
  action: (...args: Args) => Promise<void> | void,
) {
  const [isPending, setIsPending] = useState(false);
  const runningRef = useRef(false);

  const run = useCallback(
    async (...args: Args) => {
      if (runningRef.current) return;
      runningRef.current = true;
      setIsPending(true);
      try {
        await action(...args);
      } finally {
        runningRef.current = false;
        setIsPending(false);
      }
    },
    [action],
  );

  return { run, isPending };
}
