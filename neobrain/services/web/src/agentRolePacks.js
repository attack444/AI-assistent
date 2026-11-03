// =============================================================================
//  Role Packs: роль агента — это не подпись в UI, а поведение.
//
//  Роль задаёт:
//    prompt        — фрагмент system-промпта (специализация и границы);
//    allowedTools  — какие инструменты модели вообще показывать и разрешать;
//    modelPreference — необязательная рекомендация модели (пока справочно).
//
//  Если роль не найдена — используется developer с полным набором инструментов.
//  Это важно для старых AgentTask, где agentRole = "developer" по умолчанию.
// =============================================================================
const agentRoles = require("./agentRoles");

const DEFAULT_ROLE = "developer";
const ALL_TOOLS = [
  "list_files",
  "read_file",
  "write_file",
  "edit_file",
  "search_files",
  "run_command",
  "create_plan",
];

function normalizeTools(value) {
  if (!Array.isArray(value) || value.length === 0) return ALL_TOOLS.slice();
  const set = new Set(value.filter((t) => ALL_TOOLS.includes(t)));
  // Пустой/битый список не должен случайно запретить вообще всё.
  return set.size ? ALL_TOOLS.filter((t) => set.has(t)) : ALL_TOOLS.slice();
}

function getRolePack(slug) {
  const role = agentRoles.bySlug(slug) || agentRoles.bySlug(DEFAULT_ROLE) || null;
  const safe = role || {
    slug: DEFAULT_ROLE,
    title: "Агент-разработчик",
    prompt: "",
    allowedTools: ALL_TOOLS,
  };
  return {
    slug: safe.slug || DEFAULT_ROLE,
    title: safe.title || "Агент-разработчик",
    prompt: typeof safe.prompt === "string" ? safe.prompt : "",
    allowedTools: normalizeTools(safe.allowedTools),
    modelPreference: typeof safe.modelPreference === "string" ? safe.modelPreference : "",
  };
}

function toolAllowed(pack, toolName) {
  if (!pack || !Array.isArray(pack.allowedTools)) return true;
  return pack.allowedTools.includes(toolName);
}

// Текст роли добавляется в конец system-промпта. Пустой prompt ничего не
// меняет: developer-поведение остаётся прежним.
function rolePromptSuffix(pack) {
  if (!pack || !pack.prompt) return "";
  return `\n\nРОЛЬ: ${pack.title}.\n${pack.prompt}`;
}

module.exports = { DEFAULT_ROLE, ALL_TOOLS, getRolePack, toolAllowed, rolePromptSuffix };
