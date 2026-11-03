// Role Packs: роль должна реально менять prompt и набор инструментов.
// Тесты не требуют БД/Redis.
const agentRoles = require("../src/agentRoles");
const { getRolePack, ALL_TOOLS } = require("../src/agentRolePacks");

describe("agentRolePacks", () => {
  test("developer есть в каталоге и выбран по умолчанию", () => {
    expect(agentRoles.bySlug("developer")).toBeTruthy();
    expect(agentRoles.resolveSlug("developer")).toBe("developer");
    expect(agentRoles.resolveSlug("unknown-role")).toBe("developer");
    expect(getRolePack("unknown-role").slug).toBe("developer");
    // Наружу не отдаём внутренние prompt/allowedTools.
    expect(agentRoles.list()[0].prompt).toBeUndefined();
    expect(agentRoles.list()[0].allowedTools).toBeUndefined();
  });

  test("каждая роль содержит prompt и корректный список инструментов", () => {
    for (const role of agentRoles.list()) {
      const pack = getRolePack(role.slug);
      expect(pack.slug).toBe(role.slug);
      expect(typeof pack.prompt).toBe("string");
      expect(pack.prompt.length).toBeGreaterThan(20);
      expect(pack.allowedTools.length).toBeGreaterThan(0);
      for (const tool of pack.allowedTools) {
        expect(ALL_TOOLS).toContain(tool);
      }
    }
  });

  test("reviewer и seo — read-only, developer — полный набор", () => {
    expect(getRolePack("reviewer").allowedTools).not.toContain("write_file");
    expect(getRolePack("reviewer").allowedTools).not.toContain("run_command");
    expect(getRolePack("seo").allowedTools).not.toContain("write_file");
    expect(getRolePack("developer").allowedTools).toEqual(ALL_TOOLS);
  });
});
