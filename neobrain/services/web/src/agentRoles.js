// Каталог ролей ИИ-агента. Это product-config, а не отдельные модели:
// роль задаёт стартовый сценарий/подпись, backend AgentTask хранит agentRole.
const ROLES = require("./data/agent-roles.json");

function list() {
  return ROLES.slice();
}
function bySlug(slug) {
  return ROLES.find((r) => r.slug === slug) || null;
}
function resolveSlug(slug, fallback = "developer") {
  return bySlug(slug) ? slug : fallback;
}

module.exports = { list, bySlug, resolveSlug };
