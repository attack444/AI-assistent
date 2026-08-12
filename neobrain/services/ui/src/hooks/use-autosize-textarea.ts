import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * Авто-рост textarea по содержимому (минимум minRows строк).
 */
export function useAutosizeTextarea(minRows = 1, maxRows = 8) {
  const ref = useRef<HTMLTextAreaElement>(null);

  const resize = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight) || 20;
    const minH = lineHeight * minRows + 16;
    const maxH = lineHeight * maxRows + 16;
    const next = Math.min(Math.max(el.scrollHeight, minH), maxH);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > maxH ? "auto" : "hidden";
  }, [minRows, maxRows]);

  useLayoutEffect(() => {
    resize();
  }, [resize]);

  return { ref, resize };
}
