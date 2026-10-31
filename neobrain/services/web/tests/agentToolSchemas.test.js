// Схемы инструментов — контракт с моделью. Тест ловит рассинхрон с runTool:
// если схема просит `search`/`replace`, а agentTools.editFile читает
// old_string/new_string, модель получает ошибку «строка не найдена» и
// задача проваливается, хотя вызов формально «успешный».
const { getAgentTools, getAgentToolNames } = require("../src/agentToolSchemas");

describe("agentToolSchemas", () => {
  const tools = getAgentTools();
  const byName = (name) => tools.find((t) => t.function.name === name);

  test("набор инструментов: run_command доступен (выполняется в песочнице)", () => {
    const names = getAgentToolNames();
    expect(names).toEqual([
      "list_files",
      "read_file",
      "write_file",
      "edit_file",
      "search_files",
      "run_command",
      "create_plan",
    ]);
  });

  test("аварийный выключатель DISABLE_RUN_COMMAND=1 убирает run_command", () => {
    const prev = process.env.DISABLE_RUN_COMMAND;
    try {
      process.env.DISABLE_RUN_COMMAND = "1";
      expect(getAgentToolNames()).not.toContain("run_command");
    } finally {
      if (prev === undefined) delete process.env.DISABLE_RUN_COMMAND;
      else process.env.DISABLE_RUN_COMMAND = prev;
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
    const params = byName("run_command").function.parameters;
    expect(params.required).toEqual(["command"]);
    expect(params.properties.args.type).toBe("array");
    expect(params.properties.args.items.type).toBe("string");
  });

  test("write_file требует path и content", () => {
    expect(byName("write_file").function.parameters.required).toEqual(["path", "content"]);
  });
});
