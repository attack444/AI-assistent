import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

// Agent Runtime v2.2 на живом проде:
//  1) идемпотентность создания (clientRequestId);
//  2) отмена черновика задачи;
//  3) legacy /api/agent/run с taskId → 202 + Deprecation;
//  4) durable-запуск через outbox → worker (модель mock, без реальных денег).
// Тест создаёт настоящий аккаунт (уникальный email) и удаляет свои задачи.
test("agent runtime: idempotency, cancel, legacy 202, durable mock task", async ({ page }) => {
  test.setTimeout(180_000);
  const email = `e2e-agent-${Date.now()}@example.com`;
  const password = "TestPass123!";

  await page.goto("/neobrain/login");
  await page.locator('[data-auth-tab="register"]').click();
  await page.locator('#registerForm input[name="email"]').fill(email);
  await page.locator('#registerForm input[name="password"]').fill(password);
  await page.locator('#registerForm input[name="consent"]').check();
  await page.locator('#registerForm button[type="submit"]').click();
  await page.waitForURL(/\/neobrain\/(cabinet|ide)/, { timeout: 20_000 });

  const csrfCookie = (await page.context().cookies()).find((c) => c.name === "csrf");
  expect(csrfCookie).toBeTruthy();
  const headers = { "X-CSRF-Token": decodeURIComponent(csrfCookie!.value) };
  const api = page.request;

  async function createTask(data: Record<string, unknown>) {
    const res = await api.post("/api/agent/tasks", { data, headers });
    expect(res.status()).toBe(201);
    return (await res.json()).task;
  }

  async function waitTerminal(taskId: string, timeoutMs = 90_000) {
    let task: any = null;
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const res = await api.get(`/api/agent/tasks/${taskId}`);
      task = (await res.json()).task;
      if (task && ["completed", "failed", "cancelled"].includes(task.status)) return task;
      await page.waitForTimeout(1000);
    }
    return task;
  }

  // 1) Повтор с тем же clientRequestId не создаёт дубль.
  const clientRequestId = randomUUID();
  const body = { instruction: "E2E: проверка идемпотентности", mode: "build", clientRequestId };
  const first = await api.post("/api/agent/tasks", { data: body, headers });
  expect(first.status()).toBe(201);
  const firstTask = (await first.json()).task;
  const second = await api.post("/api/agent/tasks", { data: body, headers });
  expect(second.status()).toBe(200);
  const secondBody = await second.json();
  expect(secondBody.deduplicated).toBe(true);
  expect(secondBody.task.id).toBe(firstTask.id);

  // 2) Отмена ещё не запущенной задачи — сразу cancelled (детерминированно).
  const cancel = await api.post(`/api/agent/tasks/${firstTask.id}/cancel`, { data: {}, headers });
  expect(cancel.status()).toBe(200);
  expect((await cancel.json()).status).toBe("cancelled");
  const restart = await api.post(`/api/agent/tasks/${firstTask.id}/run`, { data: {}, headers });
  expect(restart.status()).toBe(409);

  // 3) legacy /api/agent/run с taskId → 202, не синхронный ответ.
  const legacyTask = await createTask({ instruction: "E2E: legacy run", mode: "build", model: "mock" });
  const legacyRun = await api.post("/api/agent/run", {
    data: { taskId: legacyTask.id, instruction: "E2E: legacy run" },
    headers,
  });
  expect(legacyRun.status()).toBe(202);
  expect(legacyRun.headers()["deprecation"]).toBe("true");
  const legacyDone = await waitTerminal(legacyTask.id);
  expect(legacyDone?.status).toBe("completed");

  const stamp = Date.now();
  // 4) Прямой durable-запуск: 202 → worker → completed.
  const directTask = await createTask({ instruction: `E2E: durable runtime ${stamp}`, mode: "build", model: "mock" });
  const directRun = await api.post(`/api/agent/tasks/${directTask.id}/run`, { data: {}, headers });
  expect(directRun.status()).toBe(202);
  expect((await directRun.json()).status).toBe("queued");
  const directDone = await waitTerminal(directTask.id);
  expect(directDone?.status).toBe("completed");
  expect(String(directDone?.result || "").length).toBeGreaterThan(0);
  // v2.4: trace сохраняется в БД вместе с задачей.
  expect(Array.isArray(directDone?.trace?.events)).toBe(true);
  expect(directDone.trace.events.length).toBeGreaterThan(0);

  // 5) /api/agent/run без taskId (авторизованный) — тоже 202 + worker.
  const autoRun = await api.post("/api/agent/run", {
    data: { instruction: `E2E: run without taskId ${stamp}`, mode: "build", model: "mock", clientRequestId: randomUUID() },
    headers,
  });
  expect(autoRun.status()).toBe(202);
  const autoId = (await autoRun.json()).taskId;
  expect(autoId).toBeTruthy();
  const autoDone = await waitTerminal(autoId);
  expect(autoDone?.status).toBe("completed");

  // Уборка: удаляем свои задачи (аккаунт остаётся, как и в остальных e2e).
  for (const id of [firstTask.id, legacyTask.id, directTask.id, autoId]) {
    await api.delete(`/api/agent/tasks/${id}`, { headers }).catch(() => {});
  }
});
