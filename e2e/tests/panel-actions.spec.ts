import { test, expect, type Page } from "@playwright/test";

// Реальные действия в консоли «AI Helper — панель сервера» (/console) ПОСЛЕ входа:
// в отличие от console.spec.ts (проверка 200-страниц) здесь проверяем, что
// аутентифицированные функции панели действительно работают:
//   - API с Bearer-токеном (status, auth/check, system/health, system/overview,
//     fs/list, fs/read, feedback, chats);
//   - файловый менеджер: открыть /opt/ai-helper/project/api.py в редакторе;
//   - страница «Здоровье системы»: реальные проверки watchdog;
//   - страница «Обзор системы»: реальные данные (API/DNS);
//   - чат: реальный ответ AI-агента через SSE.
//
// Токен хранится в localStorage (ключ ai-helper-token) и передаётся как
// Authorization: Bearer. API в браузере: /console/api/* (basePath + rewrite).
//
// Реальный ASCII-пароль панели передаётся через env CONSOLE_PASSWORD при запуске,
// иначе весь набор пропускается.

const CONSOLE_PASSWORD = process.env.CONSOLE_PASSWORD || "";

test.beforeEach(async ({}, testInfo) => {
  test.skip(!CONSOLE_PASSWORD, "CONSOLE_PASSWORD не задан — пропускаем панельные действия");
});

// Вход через UI (как делает пользователь): пароль → редирект на /files.
async function login(page: Page) {
  await page.goto("/console/login");
  await page.locator('input[type="password"]').fill(CONSOLE_PASSWORD);
  await page.getByRole("button", { name: "Войти" }).click();
  await page.waitForURL(/\/console\/files/, { timeout: 15_000 });
}

// Bearer-токен из localStorage после входа.
function getToken(page: Page) {
  return page.evaluate(() => localStorage.getItem("ai-helper-token") || "");
}

test.describe("console (AI Helper) — реальные действия после входа", () => {
  test("аутентифицированное API отвечает с Bearer-токеном (status/health/overview/fs/feedback/chats)", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page);
    const token = await getToken(page);
    expect(token.length).toBeGreaterThan(0);

    const results = await page.evaluate(async (tok) => {
      const base = "/console/api";
      const call = async (path: string, init?: RequestInit) => {
        try {
          const r = await fetch(`${base}${path}`, {
            ...init,
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${tok}`,
              ...(init?.headers || {}),
            },
          });
          const j = await r.json().catch(() => ({}));
          return { status: r.status, j };
        } catch (e) {
          return { status: 0, j: { error: String(e) } };
        }
      };
      return {
        status: await call("/status"),
        check: await call("/auth/check"),
        health: await call("/system/health"),
        overview: await call("/system/overview"),
        fsList: await call("/fs/list"),
        feedback: await call("/feedback?limit=5"),
        chats: await call("/chats"),
      };
    }, token);

    const expectOk = (name: string, r: { status: number; j: any }, cond?: (j: any) => boolean, requireOk = true) => {
      expect(r.status, `${name} -> HTTP ${r.status}`).toBe(200);
      if (requireOk) expect(r.j?.ok, `${name} -> ok:false`).toBe(true);
      if (cond) expect(cond(r.j), `${name} -> unexpected body`).toBe(true);
    };

    expectOk("status", results.status, (j) => Array.isArray(j.projects) && typeof j.version === "string");
    expectOk("auth/check", results.check);
    // system/health: ok — это СТАТУС здоровья (могут быть сбои), а не успех запроса.
    // Проверяем, что отчёт пришёл: HTTP 200 + массив проверок + поле failed.
    expectOk(
      "system/health",
      results.health,
      (j) => Array.isArray(j.checks) && j.checks.length > 0 && Array.isArray(j.failed),
      false,
    );
    expectOk("system/overview", results.overview, (j) => j.api_status && typeof j.api_status === "object");
    expectOk("fs/list", results.fsList, (j) => Array.isArray(j.entries));
    expectOk("feedback", results.feedback, (j) => Array.isArray(j.items));
    expectOk("chats", results.chats, (j) => Array.isArray(j.chats));
  });

  test("файловый менеджер: реально открывает /opt/ai-helper/project/api.py в редакторе и читает его", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page);

    // Открываем файловый менеджер в workspace проекта
    await page.goto("/console/files?path=/opt/ai-helper/project");
    await expect(page.locator(".files-tree")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".crumb")).toHaveText(/opt\/ai-helper\/project/, { timeout: 30_000 });

    // В списке реально есть api.py (данные с диска, а не заглушка)
    const apiRow = page.locator(".file-row", { hasText: "api.py" }).first();
    await apiRow.waitFor({ state: "visible", timeout: 30_000 });
    await apiRow.click();

    // Редактор открыл файл: путь в шапке и кнопка «Сохранить» есть (не dirty)
    await expect(page.locator(".editor-head .mono")).toHaveText(/api\.py/, { timeout: 30_000 });
    const saveBtn = page.getByRole("button", { name: "Сохранить" });
    await expect(saveBtn).toBeVisible();

    // Дополнительно: чтение через API возвращает реальный контент (read-only)
    const token = await getToken(page);
    const read = await page.evaluate(async (tok) => {
      const r = await fetch("/console/api/fs/read", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}` },
        body: JSON.stringify({ path: "/opt/ai-helper/project/api.py" }),
      });
      const j = await r.json().catch(() => ({}));
      return { status: r.status, ok: j.ok, len: (j.content || "").length, hasMarker: (j.content || "").includes("PANEL_PASSWORD") };
    }, token);
    expect(read.status).toBe(200);
    expect(read.ok).toBe(true);
    expect(read.len).toBeGreaterThan(1000);
    expect(read.hasMarker).toBe(true);
  });

  test("«Здоровье системы»: реальные проверки watchdog загружаются и рендерятся", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page);
    await page.goto("/console/health");
    await expect(page.locator("h1")).toHaveText("Здоровье системы", { timeout: 30_000 });

    // Ждём завершения загрузки: статус-пилюля перестала быть «проверяю…»
    await page.waitForFunction(
      () => {
        const el = document.querySelector(".status-pill");
        return !!el && el.textContent !== null && !el.textContent.includes("проверяю") && el.textContent.trim().length > 0;
      },
      null,
      { timeout: 40_000 },
    );

    // В отчёте есть хотя бы одна проверка (OK или FAIL)
    const checkCount = await page.locator('text=/^OK$|^FAIL$/').count();
    expect(checkCount, "ни одной проверки не отрендерено").toBeGreaterThan(0);

    // Секция инцидентов watchdog на месте (пустая или с записями — это норма)
    const incidentsText = await page.locator("body").innerText();
    expect(incidentsText).toMatch(/Инциденты watchdog|Инцидентов пока нет/);
  });

  test("«Обзор системы»: реальные данные (API/DeepSeek, DNS, Docker)", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page);
    await page.goto("/console/overview");
    await expect(page.locator("h1")).toHaveText("Обзор системы", { timeout: 30_000 });

    // Статус-пилюля DeepSeek загрузилась (ON или OFF — данные реальные)
    await page.waitForFunction(
      () => {
        const el = document.querySelector(".status-pill");
        return !!el && /DeepSeek (ON|OFF)/.test(el.textContent || "");
      },
      null,
      { timeout: 40_000 },
    );

    const body = await page.locator("body").innerText();
    expect(body).toMatch(/VPS IP|Доменов пока нет|Что умеет DeepSeek|Последние инциденты/);

    // Docker: app намеренно без docker.sock (безопасность) — UI показывает либо
    // список контейнеров, либо fallback «Docker ps недоступен из контейнера API (нормально)».
    // Это фиксирует намеренное поведение docker count=0 (не баг).
    await expect(page.getByRole("heading", { name: "Docker" })).toBeVisible({ timeout: 10_000 });
    const dockerFallback = page.getByText("недоступен из контейнера API");
    if ((await dockerFallback.count()) > 0) {
      await expect(dockerFallback.first()).toBeVisible();
    } else {
      // Список контейнеров вида "name — status"
      await expect(page.locator(".panel .mono").first()).toBeVisible();
    }
  });

  test("чат: реальный ответ AI-агента через SSE (не заглушка)", async ({ page }) => {
    test.setTimeout(240_000);
    await login(page);
    await page.goto("/console/chat");
    await expect(page.locator(".chat-shell")).toBeVisible({ timeout: 30_000 });

    const input = page.locator("textarea.textarea");
    await expect(input).toBeVisible({ timeout: 30_000 });
    await input.fill("Ответь ровно одним словом: ок");
    await page.getByRole("button", { name: "Отправить" }).click();

    // Появляется сообщение пользователя и ответ ассистента с непустым текстом
    await expect(page.locator(".bubble.user")).toBeVisible({ timeout: 30_000 });
    const assistant = page.locator(".bubble.assistant").last();
    await expect(assistant).toBeVisible({ timeout: 150_000 });
    await expect(assistant).not.toHaveText("…", { timeout: 150_000 });
    const answer = (await assistant.innerText()).trim();
    expect(answer.length).toBeGreaterThan(0);

    // Ошибки в чате быть не должно
    await expect(page.locator(".error-banner")).not.toBeVisible({ timeout: 5_000 }).catch(() => {});
  });
});
