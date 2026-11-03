import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

// Agent Runtime v2.1 на живом проде:
//  1) идемпотентность создания (clientRequestId);
//  2) отмена черновика задачи;
//  3) durable-запуск через outbox → worker (модель mock, без реальных денег).
// Тест создаёт настоящий аккаунт (уникальный email) и удаляет свои задачи.
test("agent runtime: idempotency, cancel, durable mock task", async ({ page }) => {
  test.setTimeout(150_000);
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

  // 2) Отмена ещё не запущенной задачи — сразу cancelled.
  const cancel = await api.post(`/api/agent/tasks/${firstTask.id}/cancel`, { data: {}, headers });
  expect(cancel.status()).toBe(200);
  expect((await cancel.json()).status).toBe("cancelled");
  const restart = await api.post(`/api/agent/tasks/${firstTask.id}/run`, { data: {}, headers });
  expect(restart.status()).toBe(409);

  // 3) Durable-запуск: 202 → worker → completed (mock не тратит реальные токены).
  const created = await api.post("/api/agent/tasks", {
    data: { instruction: "E2E: durable runtime, ответь коротко", mode: "build", model: "mock" },
    headers,
  });
  expect(created.status()).toBe(201);
  const taskId = (await created.json()).task.id;
  const run = await api.post(`/api/agent/tasks/${taskId}/run`, { data: {}, headers });
  expect(run.status()).toBe(202);
  expect((await run.json()).status).toBe("queued");

  let task: any = null;
  for (let i = 0; i < 60; i++) {
    const res = await api.get(`/api/agent/tasks/${taskId}`);
    task = (await res.json()).task;
    if (task && ["completed", "failed", "cancelled"].includes(task.status)) break;
    await page.waitForTimeout(1000);
  }
  expect(task).toBeTruthy();
  expect(task!.status).toBe("completed");
  expect(String(task!.result || "").length).toBeGreaterThan(0);

  // Уборка: удаляем свои задачи (аккаунт остаётся, как и в остальных e2e).
  await api.delete(`/api/agent/tasks/${firstTask.id}`, { headers }).catch(() => {});
  await api.delete(`/api/agent/tasks/${taskId}`, { headers }).catch(() => {});
});
