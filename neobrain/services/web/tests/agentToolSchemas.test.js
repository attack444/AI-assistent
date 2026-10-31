// Схемы инструментов — контракт с моделью. Тест ловит рассинхрон с runTool:
// если схема просит `search`/`replace`, а agentTools.editFile читает
// old_string/new_string, модель получает ошибку «строка не найдена» и
// задача проваливается, хотя вызов формально «успешный».
const { getAgentTools, getAgentToolNames } = require("../src/agentToolSchemas");

describe("agentToolSchemas", () => {
  const tools = getAgentTools();
  const byName = (name) => tools.find((t) => t.function.name === name);

  test("набор инструментов: run_command выключен до песочницы", () => {
    const names = getAgentToolNames();
    expect(names).toEqual([
      "list_files",
      "read_file",
      "write_file",
      "edit_file",
      "search_files",
      "create_plan",
    ]);
    expect(names).not.toContain("run_command");
  });

  test("run_command включается только явно (ENABLE_RUN_COMMAND=1)", () => {
    const prev = process.env.ENABLE_RUN_COMMAND;
    try {
      process.env.ENABLE_RUN_COMMAND = "1";
      expect(getAgentToolNames()).toContain("run_command");
      const params = getAgentTools().find((t) => t.function.name === "run_command").function.parameters;
      expect(params.required).toEqual(["command"]);
      expect(params.properties.args.type).toBe("array");
      expect(params.properties.args.items.type).toBe("string");
    } finally {
      if (prev === undefined) delete process.env.ENABLE_RUN_COMMAND;
      else process.env.ENABLE_RUN_COMMAND = prev;
    }
  });

  test("все схемы в формате OpenAI/DeepSeek", () => {
    for (const t of tools) {
      expect(t.type).toBe("function");
      expect(typeof t.function.name).toBe("string");
      expect(t.function.description.length).toBeGreaterThan(10);
      expect(t.function.parameters.type).toBe("object");
      expect(t.function.parameters.properties).toBeDefined();
    }
  });

  test("edit_file: old_string/new_string — как в agentTools.editFile", () => {
    const params = byName("edit_file").function.parameters;
    expect(params.required).toEqual(["path", "old_string", "new_string"]);
    expect(params.properties).toHaveProperty("old_string");
    expect(params.properties).toHaveProperty("new_string");
    expect(params.properties).not.toHaveProperty("search");
    expect(params.properties).not.toHaveProperty("replace");
  });

  test("run_command: command — программа, args — параметры", () => {
    const prev = process.env.ENABLE_RUN_COMMAND;
    try {
      process.env.ENABLE_RUN_COMMAND = "1";
      const params = getAgentTools().find((t) => t.function.name === "run_command").function.parameters;
      expect(params.required).toEqual(["command"]);
      expect(params.properties.args.type).toBe("array");
      expect(params.properties.args.items.type).toBe("string");
    } finally {
      if (prev === undefined) delete process.env.ENABLE_RUN_COMMAND;
      else process.env.ENABLE_RUN_COMMAND = prev;
    }
  });

  test("write_file требует path и content", () => {
    expect(byName("write_file").function.parameters.required).toEqual(["path", "content"]);
  });
});
