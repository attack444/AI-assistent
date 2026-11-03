// Каталог ролей ИИ-агента. Это product-config, а не отдельные модели:
// роль задаёт стартовый сценарий/подпись, backend AgentTask хранит agentRole.
const ROLES = require("./data/agent-roles.json");

function list() {
  // Наружу (в EJS/UI) отдаём только витринные поля. prompt/allowedTools —
  // внутренняя конфигурация агента, ей не место в HTML страницы.
  return ROLES.map(({ slug, icon, title, text, tags, result }) => ({
    slug, icon, title, text, tags, result,
  }));
}
function bySlug(slug) {
  return ROLES.find((r) => r.slug === slug) || null;
}
function resolveSlug(slug, fallback = "developer") {
  return bySlug(slug) ? slug : fallback;
}

module.exports = { list, bySlug, resolveSlug };
