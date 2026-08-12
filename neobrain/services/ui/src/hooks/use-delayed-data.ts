import { useEffect, useRef, useState } from "react";
import { sleep } from "@/lib/utils";

/**
 * Имитация загрузки данных из БД — показывает Skeleton, пока не «придут» данные.
 */
export function useDelayedData<T>(factory: () => T, delayMs = 900) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const factoryRef = useRef(factory);
  factoryRef.current = factory;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setData(null);

    (async () => {
      await sleep(delayMs);
      if (!cancelled) {
        setData(factoryRef.current());
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [delayMs]);

  return { data, loading };
}
