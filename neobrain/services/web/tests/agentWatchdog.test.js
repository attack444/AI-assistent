// Watchdog зависших AgentTask: истёк lease → failed, hold снят, попытка
// возвращена. Требует тестовую PostgreSQL и Redis (как api.test.js).
const { execSync } = require("child_process");
const path = require("path");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  "postgresql://neobrain:neobrain@127.0.0.1:5432/neobrain_test?schema=public";
process.env.REDIS_URL = process.env.TEST_REDIS_URL || "redis://127.0.0.1:6379/15";
process.env.LLM_GATEWAY_URL = "http://gateway.mock";

const bcrypt = require("bcryptjs");
const prisma = require("../src/db");
const redis = require("../src/redis");
const { sweep } = require("../src/agentWatchdog");

beforeAll(() => {
  execSync("npx prisma migrate deploy --schema=../../prisma/schema.prisma", {
    cwd: path.join(__dirname, ".."),
    env: process.env,
    stdio: "ignore",
  });
});

beforeEach(async () => {
  await prisma.tokenLog.deleteMany();
  await prisma.agentTaskEvent.deleteMany();
  await prisma.agentTask.deleteMany();
  await prisma.agentTaskOutbox.deleteMany();
  await prisma.session.deleteMany();
  await prisma.user.deleteMany();
  await redis.flushdb();
});

afterAll(async () => {
  await prisma.$disconnect();
  await redis.quit();
});

describe("agentWatchdog", () => {
  test("истёкший lease: задача failed, hold снят, бесплатная попытка возвращена", async () => {
    const user = await prisma.user.create({
      data: {
        email: "watchdog@test.local",
        passwordHash: await bcrypt.hash("password123", 10),
        role: "client",
        balanceRub: 0,
        reservedRub: 0.1,
        freeAttemptsLeft: 0,
      },
    });
    const task = await prisma.agentTask.create({
      data: {
        userId: user.id,
        taskType: "agent",
        instruction: "зависшая задача",
        status: "running",
        freeAttempt: true,
        reservedRub: 0.1,
        costRub: 0,
        startedAt: new Date(Date.now() - 10 * 60_000),
        leaseUntil: new Date(Date.now() - 60_000),
      },
    });

    const result = await sweep(new Date());
    expect(result.failed).toBeGreaterThanOrEqual(1);

    const fresh = await prisma.agentTask.findUnique({ where: { id: task.id } });
    expect(fresh.status).toBe("failed");
    expect(Number(fresh.reservedRub)).toBe(0);

    const freshUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(Number(freshUser.reservedRub)).toBe(0);
    expect(freshUser.freeAttemptsLeft).toBe(1);

    const events = await prisma.agentTaskEvent.findMany({ where: { taskId: task.id } });
    expect(events.some((e) => e.type === "run.failed")).toBe(true);
  });

  test("системный сбой после дебета: refund возвращает фактическую стоимость", async () => {
    const user = await prisma.user.create({
      data: {
        email: "watchdog-refund@test.local",
        passwordHash: await bcrypt.hash("password123", 10),
        role: "client",
        balanceRub: 0.99,
        reservedRub: 0,
        freeAttemptsLeft: 0,
      },
    });
    const task = await prisma.agentTask.create({
      data: {
        userId: user.id,
        taskType: "agent",
        instruction: "умерший worker после дебета",
        status: "running",
        freeAttempt: false,
        reservedRub: 0.01,
        costRub: 0.01,
        startedAt: new Date(Date.now() - 10 * 60_000),
        leaseUntil: new Date(Date.now() - 60_000),
      },
    });

    await sweep(new Date());
    const fresh = await prisma.agentTask.findUnique({ where: { id: task.id } });
    expect(fresh.status).toBe("failed");
    expect(Number(fresh.costRub)).toBe(0);

    const freshUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(Number(freshUser.balanceRub)).toBeCloseTo(1);
    expect(Number(freshUser.reservedRub)).toBe(0);

    const refund = await prisma.billingEntry.findFirst({ where: { taskId: task.id, kind: "refund" } });
    expect(refund).toBeTruthy();
    expect(Number(refund.amountRub)).toBeCloseTo(0.01);
  });

  test("живой lease не трогается", async () => {
    const user = await prisma.user.create({
      data: {
        email: "watchdog-live@test.local",
        passwordHash: await bcrypt.hash("password123", 10),
        role: "client",
        balanceRub: 1,
      },
    });
    const task = await prisma.agentTask.create({
      data: {
        userId: user.id,
        taskType: "agent",
        instruction: "живая задача",
        status: "running",
        startedAt: new Date(),
        leaseUntil: new Date(Date.now() + 2 * 60_000),
      },
    });
    await sweep(new Date());
    const fresh = await prisma.agentTask.findUnique({ where: { id: task.id } });
    expect(fresh.status).toBe("running");
  });
});
