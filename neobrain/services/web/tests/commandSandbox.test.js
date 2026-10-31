// Песочница команд: чистые проверки (без Docker) — маппинг образов и
// валидация payload. Сам запуск проверяется живым тестом на проде.
const {
  imageForCommand,
  validateJobData,
  ALLOWED_COMMANDS,
} = require("../../worker/src/commandSandbox");

describe("commandSandbox", () => {
  test("команды выбирают образ", () => {
    expect(imageForCommand("python").image).toMatch(/python/);
    expect(imageForCommand("python").entry).toBe("python3");
    expect(imageForCommand("python3").entry).toBe("python3");
    expect(imageForCommand("pip").entry).toBe("pip3");
    expect(imageForCommand("node").image).toMatch(/node/);
    expect(imageForCommand("npm").image).toMatch(/node/);
    expect(imageForCommand("git").image).toMatch(/worker/);
  });

  test("whitelist и валидация payload", () => {
    expect(ALLOWED_COMMANDS.has("node")).toBe(true);
    expect(ALLOWED_COMMANDS.has("bash")).toBe(false);

    const ok = validateJobData({ projectId: "abc-123", command: "node", args: ["--version"] });
    expect(ok.projectId).toBe("abc-123");
    expect(ok.cwd).toBe(".");
    expect(ok.timeoutMs).toBeGreaterThanOrEqual(1000);

    expect(() => validateJobData({ projectId: "../etc", command: "node" })).toThrow(/projectId/);
    expect(() => validateJobData({ projectId: "abc", command: "bash" })).toThrow(/не разрешена/);
    expect(() => validateJobData({ projectId: "abc", command: "node", args: ["/etc/passwd"] })).toThrow(/абсолютный/);
    expect(() => validateJobData({ projectId: "abc", command: "node", args: ["../../x"] })).toThrow(/абсолютный|\.\./);
    expect(() => validateJobData({ projectId: "abc", command: "node", cwd: "../.." })).toThrow(/cwd/);
  });

  test("таймаут зажат в разумные рамки", () => {
    expect(validateJobData({ projectId: "a", command: "node", timeoutMs: 1 }).timeoutMs).toBe(1000);
    expect(validateJobData({ projectId: "a", command: "node", timeoutMs: 999999 }).timeoutMs).toBe(25000);
  });
});
