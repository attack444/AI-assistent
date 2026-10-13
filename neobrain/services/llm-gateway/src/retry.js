// =============================================================================
//  RETRY с экспоненциальным backoff для вызовов LLM-провайдеров.
//
//  ТЗ п.4: если провайдер вернул 429 (Too Many Requests) или 5xx — не падаем
//  сразу, а ждём 1 сек → 2 сек → 4 сек (×N) и пробуем снова. Это даёт
//  провайдеру время «остыть» и спасает от потери дорогого запроса.
//
//  Использование:
//    const resp = await fetchWithRetry(async () => fetch(API_URL, {...}));
//    // resp — это Response (свойство .ok уже проверяется снаружи).
// =============================================================================
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Сколько раз повторить ПОСЛЕ первой попытки (итого попыток: attempts+1).
const DEFAULT_ATTEMPTS = 3;
const BASE_DELAY_MS = 1000; // 1с, 2с, 4с (множитель 2)

/**
 * Выполняет fn (должна вернуть Response) с повторами на 429 и 5xx.
 * Бросает последнюю ошибку/ответ, если всё исчерпано.
 */
async function fetchWithRetry(fn, { attempts = DEFAULT_ATTEMPTS, label = "LLM" } = {}) {
  let lastErr;
  for (let i = 0; i <= attempts; i++) {
    const resp = await fn();
    // Успех (включая 4xx кроме 429 — их не лечим повтором: например, 400
    // не станет 200 от повторения).
    if (resp.ok || (resp.status >= 400 && resp.status !== 429 && resp.status < 500)) {
      return resp;
    }
    // 429 или 5xx — можно повторить.
    if (i < attempts) {
      const retryAfter = Number(resp.headers?.get("retry-after")) || 0;
      const delay = retryAfter * 1000 || BASE_DELAY_MS * 2 ** i; // уважаем Retry-After
      console.warn(`[retry] ${label} ${resp.status}, повтор через ${delay}мс (попытка ${i + 1}/${attempts})`);
      await sleep(delay);
      continue;
    }
    // Это последняя попытка — пробрасываем наружу, gateway сделает fallback.
    const body = await resp.text().catch(() => "");
    lastErr = new Error(`${label} ${resp.status}: ${body.slice(0, 200)}`);
    throw lastErr;
  }
  throw lastErr || new Error(`${label}: неизвестная ошибка retry`);
}

module.exports = { fetchWithRetry, sleep };
