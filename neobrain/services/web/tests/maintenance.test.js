const fs = require("fs");
const os = require("os");
const path = require("path");

const flag = path.join(os.tmpdir(), `nb-maintenance-${process.pid}.flag`);
const ipsFile = path.join(os.tmpdir(), `nb-maintenance-ips-${process.pid}.flag`);
process.env.MAINTENANCE_FLAG_FILE = flag;
process.env.MAINTENANCE_ALLOW_IPS_FILE = ipsFile;
process.env.MAINTENANCE_ALLOW_EMAILS = "staff@example.com";
// Домены по умолчанию пусты: тестовые @neobrain.site НЕ проходят.
delete process.env.MAINTENANCE_ALLOW_DOMAINS;
process.env.OWNER_EMAIL = "owner@example.com";

const {
  maintenanceEnabled,
  shouldBypass,
  isAllowedUser,
  isGamesHost,
} = require("../src/middleware/maintenance");

function req(over = {}) {
  return {
    path: "/",
    method: "GET",
    hostname: "neobrain.site",
    ip: "198.51.100.1",
    user: null,
    get: () => "",
    ...over,
  };
}

describe("maintenance gate", () => {
  beforeEach(() => {
    try { fs.unlinkSync(flag); } catch (e) { /* нет файла */ }
    try { fs.unlinkSync(ipsFile); } catch (e) { /* нет файла */ }
  });
  afterAll(() => {
    try { fs.unlinkSync(flag); } catch (e) { /* нет файла */ }
    try { fs.unlinkSync(ipsFile); } catch (e) { /* нет файла */ }
  });

  test("без файла-флага сайт открыт", () => {
    expect(maintenanceEnabled()).toBe(false);
    expect(shouldBypass(req({ path: "/api/agent/run", method: "POST" }))).toBe(true);
  });

  test("с флагом закрывает клиентов, но пускает staff и служебные пути", () => {
    fs.writeFileSync(flag, "");
    expect(maintenanceEnabled()).toBe(true);

    // Закрыто
    expect(shouldBypass(req())).toBe(false);
    expect(shouldBypass(req({ path: "/neobrain/chat" }))).toBe(false);
    expect(shouldBypass(req({ path: "/api/agent/run", method: "POST" }))).toBe(false);
    expect(shouldBypass(req({ path: "/api/auth/register", method: "POST" }))).toBe(false);
    expect(shouldBypass(req({ path: "/p/abc/index.html" }))).toBe(false);

    // Открыто для входа и мониторинга
    expect(shouldBypass(req({ path: "/health" }))).toBe(true);
    expect(shouldBypass(req({ path: "/static/neobrain/js/chat.js" }))).toBe(true);
    expect(shouldBypass(req({ path: "/favicon.ico" }))).toBe(true);
    expect(shouldBypass(req({ path: "/neobrain/login" }))).toBe(true);
    expect(shouldBypass(req({ path: "/neobrain/forgot-password" }))).toBe(true);
    expect(shouldBypass(req({ path: "/neobrain/reset-password" }))).toBe(true);
    expect(shouldBypass(req({ path: "/api/auth/forgot-password", method: "POST" }))).toBe(true);
    expect(shouldBypass(req({ path: "/api/auth/reset-password", method: "POST" }))).toBe(true);
    expect(shouldBypass(req({ path: "/api/auth/login", method: "POST" }))).toBe(true);
    expect(shouldBypass(req({ path: "/api/auth/me" }))).toBe(true);

    // Staff
    expect(shouldBypass(req({ user: { role: "admin", email: "a@b.c" } }))).toBe(true);
    expect(shouldBypass(req({ user: { role: "client", email: "staff@example.com" } }))).toBe(true);
    // Тестовые аккаунты больше не пропускаются: доступ только у владельца.
    expect(shouldBypass(req({ user: { role: "client", email: "t11-1@neobrain.site" } }))).toBe(false);
    expect(shouldBypass(req({ user: { role: "client", email: "client@example.com" } }))).toBe(false);

    // Игровой сайт не закрыт
    expect(shouldBypass(req({ hostname: "5mb2.ru" }))).toBe(true);
    expect(isGamesHost("www.5mb2.ru")).toBe(true);
    expect(isGamesHost("neobrain.site")).toBe(false);

    expect(isAllowedUser({ role: "admin" })).toBe(true);
    expect(isAllowedUser({ role: "client", email: "owner@example.com" })).toBe(true);
    expect(isAllowedUser({ role: "client", email: "nobody@example.com" })).toBe(false);
  });

  test("IP из allow-файла проходит без логина, остальные — нет", () => {
    fs.writeFileSync(flag, "");
    fs.writeFileSync(ipsFile, "203.0.113.7\n");
    expect(shouldBypass(req({ ip: "203.0.113.7" }))).toBe(true);
    expect(shouldBypass(req({ ip: "::ffff:203.0.113.7" }))).toBe(true);
    expect(shouldBypass(req({ ip: "198.51.100.1" }))).toBe(false);
    expect(shouldBypass(req({ ip: "203.0.113.7", path: "/api/agent/run", method: "POST" }))).toBe(true);
  });
});
