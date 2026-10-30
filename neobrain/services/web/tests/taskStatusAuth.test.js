// Тесты проверки владельца у статуса фоновых задач (закрытие IDOR).
//
// До правки GET /api/tasks/:queue/:id и /api/integrations/status/:queue/:id
// отдавали job.returnvalue кому угодно. id задач BullMQ автоинкрементные,
// поэтому чужие результаты (URL и мета SEO-аудита, вывод learn-check)
// читались перебором.
//
// Здесь проверяется сама логика доступа; сеть/Redis не нужны — очереди
// подменяются заглушками.

jest.mock("../src/db", () => ({
  project: { findFirst: jest.fn() },
}));

const prisma = require("../src/db");
const { queues, getJobStatusForUser } = require("../src/queue");

function fakeJob(data) {
  return {
    id: "job-1",
    data,
    progress: 100,
    returnvalue: { secret: "чужие данные" },
    failedReason: null,
    getState: async () => "completed",
  };
}

function stubQueue(name, job) {
  jest.spyOn(queues[name], "getJob").mockResolvedValue(job);
}

afterEach(() => {
  jest.restoreAllMocks();
  prisma.project.findFirst.mockReset();
});

describe("getJobStatusForUser", () => {
  test("seoAudit: владелец получает результат", async () => {
    stubQueue("seoAudit", fakeJob({ userId: "u1" }));
    const res = await getJobStatusForUser("seoAudit", "job-1", { id: "u1", role: "client" });
    expect(res.state).toBe("completed");
    expect(res.result).toEqual({ secret: "чужие данные" });
  });

  test("seoAudit: чужой пользователь получает not_found, а не результат", async () => {
    stubQueue("seoAudit", fakeJob({ userId: "u1" }));
    const res = await getJobStatusForUser("seoAudit", "job-1", { id: "u2", role: "client" });
    expect(res).toEqual({ state: "not_found" });
  });

  test("seoAudit: задача без userId никому не отдаётся (кроме админа)", async () => {
    stubQueue("seoAudit", fakeJob({}));
    expect(await getJobStatusForUser("seoAudit", "job-1", { id: "u1", role: "client" }))
      .toEqual({ state: "not_found" });
  });

  test("deploy: владелец проекта получает результат", async () => {
    stubQueue("deploy", fakeJob({ projectId: "p1" }));
    prisma.project.findFirst.mockResolvedValue({ id: "p1" });
    const res = await getJobStatusForUser("deploy", "job-1", { id: "u1", role: "client" });
    expect(res.state).toBe("completed");
    expect(prisma.project.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "p1", ownerId: "u1" } })
    );
  });

  test("deploy: чужой проект недоступен", async () => {
    stubQueue("deploy", fakeJob({ projectId: "p1" }));
    prisma.project.findFirst.mockResolvedValue(null);
    expect(await getJobStatusForUser("deploy", "job-1", { id: "u2", role: "client" }))
      .toEqual({ state: "not_found" });
  });

  test("deploy: задача без projectId не отдаётся пользователю", async () => {
    stubQueue("deploy", fakeJob({}));
    expect(await getJobStatusForUser("deploy", "job-1", { id: "u1", role: "client" }))
      .toEqual({ state: "not_found" });
  });

  test("gameRelease: только админ", async () => {
    stubQueue("gameRelease", fakeJob({ releaseId: "r1" }));
    expect(await getJobStatusForUser("gameRelease", "job-1", { id: "u1", role: "client" }))
      .toEqual({ state: "not_found" });
    const admin = await getJobStatusForUser("gameRelease", "job-1", { id: "a1", role: "admin" });
    expect(admin.state).toBe("completed");
  });

  test("неизвестная очередь → not_found (раньше был 500)", async () => {
    expect(await getJobStatusForUser("hackQueue", "1", { id: "u1", role: "client" }))
      .toEqual({ state: "not_found" });
    expect(await getJobStatusForUser("__proto__", "1", { id: "u1", role: "client" }))
      .toEqual({ state: "not_found" });
  });

  test("несуществующая задача → not_found", async () => {
    stubQueue("seoAudit", null);
    expect(await getJobStatusForUser("seoAudit", "999", { id: "u1", role: "client" }))
      .toEqual({ state: "not_found" });
  });

  test("админ видит любую задачу", async () => {
    stubQueue("seoAudit", fakeJob({ userId: "u1" }));
    const res = await getJobStatusForUser("seoAudit", "job-1", { id: "a1", role: "admin" });
    expect(res.state).toBe("completed");
  });
});
