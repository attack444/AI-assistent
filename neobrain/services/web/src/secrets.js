// =============================================================================
//  Чтение секретов: сначала Docker Secrets (/run/secrets/<name>),
//  если файла нет — fallback на process.env.
//
//  Зачем: docker secrets монтируются в tmpfs (в памяти), НЕ видны в
//  docker inspect и /proc/*/environ. Это защищает от RCE-утечек.
//
//  Имя секрета: SCREAMING_SNAKE_CASE. Docker монтирует как /run/secrets/<lower_snake>.
//  Пример: SESSION_SECRET → /run/secrets/session_secret → env SESSION_SECRET.
// =============================================================================
const fs = require("fs");
const path = require("path");

const SECRETS_DIR = process.env.SECRETS_DIR || "/run/secrets";

function readSecret(name) {
  // 1. Пробуем Docker Secret (файл /run/secrets/<lower_name>)
  const dockerSecretPath = path.join(SECRETS_DIR, name.toLowerCase());
  try {
    if (fs.existsSync(dockerSecretPath)) {
      return fs.readFileSync(dockerSecretPath, "utf-8").trim();
    }
  } catch (err) {
    console.error(`[secrets] не удалось прочитать ${dockerSecretPath}:`, err.message);
  }
  // 2. Fallback: env (dev / compose / старые деплои)
  return process.env[name] || "";
}

module.exports = { readSecret };
