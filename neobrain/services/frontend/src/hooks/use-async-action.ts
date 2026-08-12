import { useCallback, useRef, useState } from "react";

/**
 * Защита от повторной отправки формы/запроса.
 *
 * Пока предыдущий вызов `run` не завершился, повторные клики игнорируются —
 * кнопка должна использовать `isPending` для атрибута `disabled` и показа спиннера.
 * Используй на всех кнопках отправки (оплата, создание поста, запрос к ИИ и т.п.).
 */
export function useAsyncAction<Args extends unknown[]>(
  action: (...args: Args) => Promise<void> | void,
) {
  const [isPending, setIsPending] = useState(false);
  const pendingRef = useRef(false);

  const run = useCallback(
    async (...args: Args) => {
      if (pendingRef.current) return;
      pendingRef.current = true;
      setIsPending(true);
      try {
        await action(...args);
      } finally {
        pendingRef.current = false;
        setIsPending(false);
      }
    },
    [action],
  );

  return { run, isPending };
}
