// =============================================================================
//  Чтение секретов: сначала Docker Secrets (/run/secrets/<name>),
//  если файла нет — fallback на process.env.
// =============================================================================
const fs = require("fs");
const path = require("path");
const SECRETS_DIR = process.env.SECRETS_DIR || "/run/secrets";
function readSecret(name) {
  const p = path.join(SECRETS_DIR, name.toLowerCase());
  try {
    if (fs.existsSync(p)) return fs.readFileSync(p, "utf-8").trim();
  } catch {}
  return process.env[name] || "";
}
module.exports = { readSecret };
