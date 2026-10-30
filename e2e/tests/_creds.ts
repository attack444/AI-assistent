/**
 * Учётные данные для e2e-тестов — ТОЛЬКО из переменных окружения.
 *
 * Раньше пароль прод-админа был вписан прямо в spec-файлы, а тесты ходят на
 * живой прод (https://neobrain.site). Это утечка: репозиторий, история git,
 * любой скриншот лога. Пароль ротирован 2026-10-30, креды вынесены сюда.
 *
 * Как задать (локально или в CI):
 *   E2E_ADMIN_EMAIL=...  E2E_ADMIN_PASSWORD=...
 *   E2E_DEMO_EMAIL=...   E2E_DEMO_PASSWORD=...
 *
 * Пустое значение — это НЕ «по умолчанию»: тест, которому нужен логин,
 * упадёт на форме входа с понятной причиной. Тихий вход под дефолтным
 * паролем был бы хуже (fake-success).
 */

export const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "";
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "";

export const DEMO_EMAIL = process.env.E2E_DEMO_EMAIL || "";
export const DEMO_PASSWORD = process.env.E2E_DEMO_PASSWORD || "";

/** Бросает понятную ошибку, если креды админа не заданы. */
export function requireAdminCreds(): { email: string; password: string } {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error(
      "Не заданы E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD. " +
        "См. e2e/README.md — тесты ходят на живой прод и требуют реальных кредов."
    );
  }
  return { email: ADMIN_EMAIL, password: ADMIN_PASSWORD };
}

/** Бросает понятную ошибку, если креды демо-аккаунта не заданы. */
export function requireDemoCreds(): { email: string; password: string } {
  if (!DEMO_EMAIL || !DEMO_PASSWORD) {
    throw new Error(
      "Не заданы E2E_DEMO_EMAIL / E2E_DEMO_PASSWORD. См. e2e/README.md."
    );
  }
  return { email: DEMO_EMAIL, password: DEMO_PASSWORD };
}
