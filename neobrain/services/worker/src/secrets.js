// См. services/web/src/secrets.js — тот же хелпер для worker.
const fs = require("fs");
const path = require("path");
const SECRETS_DIR = process.env.SECRETS_DIR || "/run/secrets";
function readSecret(name) {
  const dockerSecretPath = path.join(SECRETS_DIR, name.toLowerCase());
  try {
    if (fs.existsSync(dockerSecretPath)) {
      return fs.readFileSync(dockerSecretPath, "utf-8").trim();
    }
  } catch (err) {
    console.error(`[secrets] не удалось прочитать ${dockerSecretPath}:`, err.message);
  }
  return process.env[name] || "";
}
module.exports = { readSecret };
