// =============================================================================
//  РЕЖИМ ТЕХРАБОТ: временно закрыть сайт от клиентов (2026-11-01).
//
//  Зачем: пока дорабатываем ИИ-агента и гоняем модель за реальные деньги,
//  посторонние не должны попасть ни в чат, ни в API агента, ни в превью.
//
//  Включается ФАЙЛОМ-ФЛАГОМ на общем томе (по умолчанию /data/sites/.maintenance):
//    включить:  touch /opt/neobrain/deployed-sites/.maintenance   (на хосте)
//    выключить: rm /opt/neobrain/deployed-sites/.maintenance
//  Рестарт/деплой не нужен — флаг проверяется на каждом запросе.
//
//  Кому можно:
//    - роль admin;
//    - email из OWNER_EMAIL / ADMIN_EMAIL / MAINTENANCE_ALLOW_EMAILS;
//    - домены из MAINTENANCE_ALLOW_DOMAINS — по умолчанию ПУСТО. Тестовые
//      аккаунты @neobrain.site больше не пропускаются: пока идёт разработка,
//      доступ к сайту и к вызовам модели — только у владельца.
//    - страницы входа/выхода/me, /health, /static, /favicon — чтобы можно
//      было войти и чтобы мониторинг/деплой видели живой процесс.
//
//  Игровой сайт 5mb2.ru (hostsGames) НЕ закрывается: это другой продукт.
//  Если нужно закрыть и его — задать MAINTENANCE_INCLUDE_GAMES=1.
// =============================================================================
const fs = require("fs");
const config = require("../config");

const FLAG_FILE = process.env.MAINTENANCE_FLAG_FILE || "/data/sites/.maintenance";
// Точечный доступ владельца без логина (например, во время техработ):
// файл со списком IP, по одному в строке. Клиенты с других IP остаются за 503.
const ALLOW_IPS_FILE = process.env.MAINTENANCE_ALLOW_IPS_FILE || "/data/sites/.maintenance-allow-ips";

function maintenanceEnabled() {
  try {
    return fs.existsSync(FLAG_FILE);
  } catch {
    return false;
  }
}

function allowedIps() {
  try {
    return fs
      .readFileSync(ALLOW_IPS_FILE, "utf8")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function clientIp(req) {
  return String(req.ip || "").replace(/^::ffff:/, "").trim();
}

function listFromEnv(name, fallback) {
  const raw = String(process.env[name] || fallback || "");
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
}

function allowedEmails() {
  const set = new Set(listFromEnv("MAINTENANCE_ALLOW_EMAILS", ""));
  for (const e of [process.env.OWNER_EMAIL, process.env.ADMIN_EMAIL]) {
    if (e) set.add(String(e).trim().toLowerCase());
  }
  return set;
}

function allowedDomains() {
  // По умолчанию пусто: доступ только у владельца (admin/его email).
  return listFromEnv("MAINTENANCE_ALLOW_DOMAINS", "");
}

function isGamesHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  return (config.hostsGames || []).some((h) => host === h || host.endsWith("." + h));
}

function isAllowedUser(user) {
  if (!user) return false;
  if (user.role === "admin") return true;
  const email = String(user.email || "").trim().toLowerCase();
  if (!email) return false;
  if (allowedEmails().has(email)) return true;
  const domain = email.split("@")[1] || "";
  return allowedDomains().includes(domain);
}

function isGamesRequest(req) {
  return isGamesHost(req.hostname) && process.env.MAINTENANCE_INCLUDE_GAMES !== "1";
}

function shouldBypass(req) {
  if (!maintenanceEnabled()) return true;
  if (isGamesRequest(req)) return true;
  if (allowedIps().includes(clientIp(req))) return true;

  const p = req.path || "";
  if (p === "/health" || p === "/favicon.ico" || p.startsWith("/favicon")) return true;
  if (p.startsWith("/static/")) return true;

  // Вход/выход/проверка сессии — иначе staff не сможет войти.
  if (req.method === "GET" && p === "/neobrain/login") return true;
  // Восстановление пароля должно работать и во время техработ: иначе
  // владелец, забывший пароль, остаётся без доступа к сайту.
  if (req.method === "GET" && (p === "/neobrain/forgot-password" || p === "/neobrain/reset-password")) return true;
  if (p === "/api/auth/forgot-password" || p === "/api/auth/reset-password") return true;
  if (p === "/api/auth/login" || p === "/api/auth/logout" || p === "/api/auth/me") return true;

  return isAllowedUser(req.user);
}

function maintenance(req, res, next) {
  if (shouldBypass(req)) return next();

  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.set("Retry-After", "3600");
  res.set("X-Robots-Tag", "noindex, nofollow");

  const wantsJson =
    (req.path || "").startsWith("/api/") ||
    String(req.get("accept") || "").includes("application/json");
  if (wantsJson) {
    return res.status(503).json({
      error: "Идут технические работы. Доступ временно закрыт.",
      code: "maintenance",
    });
  }

  return res.status(503).render("maintenance", { title: "Технические работы" }, (err, html) => {
    if (err) {
      return res
        .status(503)
        .type("html")
        .send("<!doctype html><html lang=ru><meta charset=utf-8><title>Технические работы</title><h1>Идут технические работы</h1>");
    }
    res.send(html);
  });
}

module.exports = {
  maintenance,
  maintenanceEnabled,
  shouldBypass,
  isAllowedUser,
  isGamesHost,
  allowedIps,
  FLAG_FILE,
  ALLOW_IPS_FILE,
};
