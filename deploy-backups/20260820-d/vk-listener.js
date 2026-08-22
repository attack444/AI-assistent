#!/usr/bin/env node
// =============================================================================
//  VK two-way messaging listener (classic Long Poll via community token).
//
//  Назначение: двусторонняя переписка админа с сервером в VK + агент-исполнитель.
//   - получает входящие сообщения админа через Long Poll (messages.getLongPollServer)
//   - команды (read-only): «статус», «сайты», «логи», «инциденты», «отчёт», «диск», «помощь»
//   - команды с подтверждением: «исправить», «сделай …», «обнови …»
//   - цикл подтверждения: опасное действие → план → «да/ок/выполни» → исполнение
//   - мост к LLM-агенту (agent.py run_agent / DeepSeek) для задач «сделай/обнови»
//   - журнал действий агента: /opt/vk-listener/agent_actions.jsonl
//
//  Запуск: node /opt/vk-listener/vk-listener.js  (под systemd, см. systemd unit)
//  Токен читается из /opt/ai-helper/neobrain/.env (VK_COMMUNITY_TOKEN / VK_ADMIN_USER_ID).
// =============================================================================
const fs = require("fs");
const { spawn, exec } = require("child_process");

const ENV_FILE = "/opt/ai-helper/neobrain/.env";
const STATE_FILE = "/tmp/vk-listener-state.json";
const PENDING_FILE = "/opt/vk-listener/pending_approval.json";
const ACTIONS_FILE = "/opt/vk-listener/agent_actions.jsonl";
const HEALTH_SCRIPT = "/opt/ai-helper/project/system_health.py";
// Мост живёт в /opt/ai-helper/project (примонтирован как /app в контейнере ai-helper-app)
// и запускается ВНУТРИ контейнера, где есть все Python-зависимости агента.
const AGENT_SCRIPT = "/opt/ai-helper/project/agent_bridge.py";
const API = "https://api.vk.com/method";
const V = "5.199";
const APPROVAL_TIMEOUT_MS = 10 * 60 * 1000; // 10 минут на подтверждение

// ---------------------------------------------------------------------------
//  .env loader (без внешних зависимостей)
// ---------------------------------------------------------------------------
function loadEnv(file) {
  const out = {};
  let txt;
  try {
    txt = fs.readFileSync(file, "utf8");
  } catch (e) {
    console.error("[vk-listener] cannot read " + file + ":", e.message);
    process.exit(1);
  }
  for (const line of txt.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let val = m[2];
    if (val.length >= 2 && ((val[0] === '"' && val.endsWith('"')) || (val[0] === "'" && val.endsWith("'")))) {
      val = val.slice(1, -1);
    }
    out[m[1]] = val;
  }
  return out;
}

const env = loadEnv(ENV_FILE);
const TOKEN = env.VK_COMMUNITY_TOKEN || "";
const ADMIN_ID = String(env.VK_ADMIN_USER_ID || "").trim();

if (!TOKEN || !ADMIN_ID) {
  console.error("[vk-listener] VK_COMMUNITY_TOKEN / VK_ADMIN_USER_ID not set in " + ENV_FILE);
  process.exit(1);
}

// ---------------------------------------------------------------------------
//  Состояние (последний ts Long Poll — переживает рестарты)
// ---------------------------------------------------------------------------
function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return { ts: 0 };
  }
}
function saveState(s) {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(s));
  } catch (e) {
    console.error("[vk-listener] cannot write state:", e.message);
  }
}

// ---------------------------------------------------------------------------
//  Журнал действий агента (аудит)
// ---------------------------------------------------------------------------
function logAction(entry) {
  try {
    fs.appendFileSync(
      ACTIONS_FILE,
      JSON.stringify({ at: new Date().toISOString(), ...entry }, null, 0) + "\n"
    );
  } catch (e) {
    console.error("[vk-listener] cannot write actions log:", e.message);
  }
}

// ---------------------------------------------------------------------------
//  Ожидающее подтверждение (цикл L2)
// ---------------------------------------------------------------------------
function loadPending() {
  try {
    const p = JSON.parse(fs.readFileSync(PENDING_FILE, "utf8"));
    if (p && p.expires && Date.now() > p.expires) return null; // протухло
    return p;
  } catch {
    return null;
  }
}
function savePending(p) {
  try {
    fs.writeFileSync(PENDING_FILE, JSON.stringify(p));
  } catch (e) {
    console.error("[vk-listener] cannot write pending:", e.message);
  }
}
function clearPending() {
  try {
    fs.unlinkSync(PENDING_FILE);
  } catch {}
}

// ---------------------------------------------------------------------------
//  VK API
// ---------------------------------------------------------------------------
async function vkCall(method, params, post = false) {
  params.access_token = TOKEN;
  params.v = V;
  const qs = new URLSearchParams(params).toString();
  const url = `${API}/${method}?${qs}`;
  const resp = await fetch(url, { method: post ? "POST" : "GET" });
  const data = await resp.json();
  if (data.error) throw new Error(`${data.error.error_code}: ${data.error.error_msg}`);
  return data.response;
}

async function getLongPollServer() {
  return vkCall("messages.getLongPollServer", { need_pts: 0 });
}

async function longPollCheck(server, key, ts) {
  const url = `https://${server}?act=a_check&key=${encodeURIComponent(key)}&ts=${ts}&wait=25&mode=2`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(30000) });
  return resp.json();
}

async function sendToAdmin(text) {
  return vkCall(
    "messages.send",
    {
      user_id: ADMIN_ID,
      message: String(text),
      random_id: String(Date.now() * 1000 + Math.floor(Math.random() * 1000)),
    },
    true
  );
}

// ---------------------------------------------------------------------------
//  Диагностика (system_health.py)
// ---------------------------------------------------------------------------
function runHealth(remediate) {
  return new Promise((resolve) => {
    const args = [HEALTH_SCRIPT, "--json", "--base", "https://127.0.0.1", "--host", "5mb2.ru"];
    if (remediate) args.push("--remediate");
    const cp = spawn("python3", args, { timeout: 180000 });
    let out = "";
    cp.stdout.on("data", (d) => (out += d));
    cp.stderr.on("data", (d) => (out += d));
    cp.on("close", () => {
      try {
        resolve({ ok: true, json: JSON.parse(out) });
      } catch {
        resolve({ ok: false, error: out.slice(0, 2000) });
      }
    });
    cp.on("error", (e) => resolve({ ok: false, error: e.message }));
  });
}

function formatHealth(r) {
  if (!r.ok) return "Ошибка диагностики:\n" + r.error;
  const j = r.json;
  const lines = [];
  lines.push(`🩺 Статус сервера: ${j.ok ? "✅ ВСЁ ОК" : "❌ ЕСТЬ ПРОБЛЕМЫ"}`);
  lines.push(`   Время: ${j.at}`);
  for (const c of j.checks || []) {
    const mark = c.ok ? "✅" : "❌";
    const detail = c.error ? ` — ${c.error}` : ` — HTTP ${c.status}`;
    if (c.warn) lines.push(`⚠️  ${c.label}${detail} (${c.warn})`);
    else lines.push(`${mark} ${c.label}${detail}`);
  }
  const acts = (j.actions || []).filter((a) => a);
  if (acts.length) lines.push("🛠 Выполнено: " + acts.join("; "));
  const failed = (j.checks || []).filter((c) => !c.ok);
  if (!failed.length) lines.push("Все проверки пройдены, проблем не найдено.");
  return lines.join("\n");
}

function runDisk() {
  return new Promise((resolve) => {
    exec("df -h / | tail -1", { timeout: 15000 }, (err, stdout) => {
      if (err) return resolve("Ошибка проверки диска: " + err.message);
      const p = stdout.trim().split(/\s+/);
      if (p.length < 5) return resolve("Не удалось распарсить df:\n" + stdout);
      resolve(`💾 Диск: всего ${p[1]}, занято ${p[2]}, свободно ${p[3]}, загрузка ${p[4]}`);
    });
  });
}

// ---------------------------------------------------------------------------
//  Новые read-only команды
// ---------------------------------------------------------------------------
function runSites() {
  return new Promise((resolve) => {
    exec(
      "docker ps --format '{{.Names}}\\t{{.Status}}' | sort",
      { timeout: 20000 },
      (err, stdout) => {
        if (err) return resolve("Ошибка: " + err.message);
        const lines = stdout.trim().split(/\n/).filter(Boolean);
        const site = lines.filter((l) => l.includes("\tsite-") || /^\s*site-/.test(l));
        const core = lines.filter((l) => !/^\s*site-/.test(l));
        const out = ["🗂 Контейнеры (docker):"];
        for (const l of core.slice(0, 20)) out.push("  " + l.replace(/\t/g, " — "));
        if (site.length) {
          out.push("Сайты-песочницы:");
          for (const l of site) out.push("  " + l.replace(/\t/g, " — "));
        }
        resolve(out.join("\n"));
      }
    );
  });
}

function runLogs(target) {
  return new Promise((resolve) => {
    // target: systemd-имя (vk-listener, nginx, docker) или docker-контейнер
    const allowedSystemd = /^[a-z0-9-_.]+$/i;
    if (!allowedSystemd.test(target) || target.length > 60) {
      return resolve("Некорректное имя сервиса: " + target);
    }
    const cmd = `journalctl -u ${target} -n 25 --no-pager 2>/dev/null | tail -25 || echo "нет systemd-юнита: ${target}"`;
    exec(cmd, { timeout: 20000 }, (err, stdout) => {
      if (err || !stdout.trim()) {
        // пробуем docker logs
        exec(
          `docker logs --tail 25 ${target} 2>&1 | tail -25`,
          { timeout: 20000 },
          (e2, s2) => {
            if (e2 || !s2.trim()) return resolve(`Сервис/контейнер «${target}» не найден.`);
            resolve(`📄 Логи ${target}:\n` + s2.trim().slice(0, 3500));
          }
        );
      } else {
        resolve(`📄 Логи ${target}:\n` + stdout.trim().slice(0, 3500));
      }
    });
  });
}

function runIncidents() {
  return new Promise((resolve) => {
    exec(
      "tail -15 ~/.ai-helper/system_incidents.jsonl 2>/dev/null || tail -15 /root/.ai-helper/system_incidents.jsonl 2>/dev/null",
      { timeout: 15000 },
      (err, stdout) => {
        if (err || !stdout.trim()) return resolve("Журнал инцидентов пуст или недоступен.");
        const lines = stdout.trim().split(/\n/).filter(Boolean);
        const out = ["⚠️ Последние инциденты (watchdog):"];
        for (const line of lines.slice(-12)) {
          try {
            const it = JSON.parse(line);
            out.push(
              `  ${it.at} — ${it.message || it.type || "?"}` +
              (it.checks && it.checks.length ? ` (${it.checks[0].error || ""})` : "")
            );
          } catch {}
        }
        resolve(out.join("\n"));
      }
    );
  });
}

function runReport() {
  return new Promise((resolve) => {
    exec(
      "docker ps --format '{{.Names}}\\t{{.Status}}' | grep -c '' 2>/dev/null; echo; tail -8 /var/log/ai-helper/ops_advisor.log 2>/dev/null | tail -8",
      { timeout: 20000 },
      (err, stdout) => {
        const s = stdout.trim();
        resolve(
          "📊 Краткий отчёт:\n" +
          (s ? s.slice(0, 3000) : "Не удалось собрать отчёт.") +
          "\n\nКоманда «отчёт» = статус + инциденты + рекомендации ops_advisor."
        );
      }
    );
  });
}

// ---------------------------------------------------------------------------
//  Мост к LLM-агенту (агент.py run_agent / DeepSeek) — Этап C
//  Вызывает отдельный Python-скрипт /opt/vk-listener/agent_bridge.py,
//  который печатает JSON {reply, tools, error}.
// ---------------------------------------------------------------------------
function runAgentBridge(userMessage, taskKind) {
  return new Promise((resolve) => {
    // Мост выполняется ВНУТРИ контейнера ai-helper-app, где есть все зависимости.
    // Скрипт agent_bridge.py виден там как /app/agent_bridge.py (bind /opt/ai-helper/project).
    const cp = spawn(
      "docker",
      ["exec", "-w", "/app", "ai-helper-app", "python3", AGENT_SCRIPT, taskKind, userMessage],
      {
        timeout: 240000,
        env: { ...process.env, LLM_PREFER_FREE: "0" },
      }
    );
    let out = "";
    cp.stdout.on("data", (d) => (out += d));
    cp.stderr.on("data", (d) => (out += d));
    cp.on("close", () => {
      // последняя строка — JSON-ответ
      const lines = out.trim().split(/\n/).filter(Boolean);
      const last = lines[lines.length - 1] || "";
      try {
        resolve({ ok: true, json: JSON.parse(last) });
      } catch {
        resolve({ ok: false, error: out.slice(0, 2000) });
      }
    });
    cp.on("error", (e) => resolve({ ok: false, error: e.message }));
  });
}

// ---------------------------------------------------------------------------
//  Исполнение подтверждённого действия (L2)
// ---------------------------------------------------------------------------
async function executeApproved(pending, confirmText) {
  const kind = pending.kind || "fix";
  const target = pending.target || "";
  logAction({ kind: "approve", task: kind, target, text: confirmText, approved: true });

  if (kind === "fix") {
    const r = await runHealth(true);
    return "🔧 Исправляю по подтверждению...\n\n" + formatHealth(r);
  }
  if (kind === "agent") {
    const r = await runAgentBridge(target, "execute");
    if (!r.ok) return "⚠️ Ошибка LLM-агента:\n" + r.error;
    const j = r.json || {};
    if (j.error) return "⚠️ LLM-агент вернул ошибку:\n" + j.error;
    logAction({ kind: "agent_exec", task: target, tools: j.tools, reply: (j.reply || "").slice(0, 500) });
    return "🤖 Агент выполнил задачу:\n\n" + (j.reply || "готово").slice(0, 3500);
  }
  if (kind === "restart") {
    const safe = /^[a-z0-9_.-]+$/i.test(target);
    if (!safe) return "⚠️ Некорректное имя контейнера.";
    const out = await new Promise((resolve) => {
      exec(`docker restart ${target}`, { timeout: 90000 }, (e, so, se) =>
        resolve(e ? (se || e.message) : "OK")
      );
    });
    return "🔄 Рестарт " + target + ": " + out;
  }
  return "Действие выполнено.";
}

// ---------------------------------------------------------------------------
//  Обработчик входящего сообщения (команды + цикл подтверждения)
// ---------------------------------------------------------------------------
async function handleMessage(text) {
  const t = (text || "").trim().toLowerCase();

  // ── Цикл подтверждения: ответ «да/ок/выполни» на ожидающее действие ──
  if (/^(да|ок|окей|го|выполняй|выполни|подтверждаю|yes|yes please|конечно|давай)\b/i.test(t)) {
    const pending = loadPending();
    if (pending) {
      clearPending();
      return await executeApproved(pending, text);
    }
    return "🤖 Нет ожидающих действий. Отправь «помощь», чтобы увидеть команды.";
  }
  if (/^(нет|не надо|отмена|cancel|отбой|no|стоп)\b/i.test(t)) {
    const pending = loadPending();
    if (pending) {
      clearPending();
      logAction({ kind: "cancel", task: pending.target, text: text });
      return "🚫 Действие отменено.";
    }
  }

  // ── Команда «исправить» (L2 — с подтверждением) ──
  if (/^(fix|исправ|ремонт|почини|remediate)/.test(t) || t.includes("исправ") || t.includes("почини")) {
    savePending({ kind: "fix", target: "", expires: Date.now() + APPROVAL_TIMEOUT_MS });
    return [
      "🔧 Запускаю диагностику (read-only) и предлагаю план исправления.",
      "",
      "📋 План:",
      "• Проверить API/DeepSeek/панель/сайты",
      "• Перезапустить упавшие контейнеры (если нужно)",
      "• Повторная проверка",
      "",
      "⚠️ Это действие ИЗМЕНИТ состояние (docker restart).",
      "Подтверди: «да» — выполнить, «нет» — отмена.",
    ].join("\n");
  }

  // ── Read-only команды ──
  if (/^(статус|health|проверка|status|диагностик)/.test(t) || t.includes("статус") || t.includes("провер")) {
    const r = await runHealth(false);
    return "📊 Проверка сервера:\n\n" + formatHealth(r);
  }
  if (/^(сайты|сайт|sites|containers|контейнеры)/.test(t) || t.includes("сайты")) {
    return await runSites();
  }
  const logMatch = t.match(/^(?:логи|лог|logs)\s+(.+)$/);
  if (logMatch) {
    return await runLogs(logMatch[1].trim());
  }
  if (/^(инциденты|incidents|сбои)/.test(t) || t.includes("инцидент")) {
    return await runIncidents();
  }
  if (/^(отчёт|отчет|report|сводка|итог)/.test(t) || t.includes("отчёт") || t.includes("отчет")) {
    return await runReport();
  }
  if (/^(диск|disk)/.test(t) || t.includes("диск")) {
    return await runDisk();
  }

  // ── Задачи агенту/LLM (L1-L2): «сделай …», «обнови …», «исправь …» ──
  const agentMatch = t.match(/^(?:сделай|создай|обнови|исправь|почини|напиши|добавь|измени|найди)\s+(.+)$/);
  if (agentMatch) {
    const task = agentMatch[1].trim();
    const isUpdate = /^(обнови|актуализируй)/.test(agentMatch[1]);
    // План через LLM (read-only), исполнение — после подтверждения
    const plan = await runAgentBridge(task, "plan");
    if (!plan.ok) return "⚠️ Не удалось составить план:\n" + plan.error;
    const j = plan.json || {};
    const reply = (j.reply || "План готов.").slice(0, 2500);
    savePending({
      kind: "agent",
      target: task,
      expires: Date.now() + APPROVAL_TIMEOUT_MS,
      isUpdate: !!isUpdate,
    });
    logAction({ kind: "agent_plan", task, reply: reply.slice(0, 300) });
    return [
      "🤖 Задача агенту: «" + task + "»",
      "",
      "📋 План (read-only):",
      reply,
      "",
      "⚠️ Выполнение ИЗМЕНИТ файлы/систему.",
      "Подтверди: «да» — выполнить, «нет» — отмена.",
    ].join("\n");
  }

  if (/^(помощь|help|команды|старт|start|меню)/.test(t)) {
    return helpText();
  }

  return "🤖 Принято: «" + text + "»\n\n" + helpText();
}

function helpText() {
  return [
    "🤖 Я — бот-помощник сервера + агент-исполнитель.",
    "",
    "Read-only (выполняю сразу):",
    "• «статус» — диагностика всех сервисов и сайтов",
    "• «сайты» — список всех контейнеров/сайтов",
    "• «логи <сервис|контейнер>» — хвост журнала",
    "• «инциденты» — последние сбои watchdog",
    "• «отчёт» — сводка + рекомендации",
    "• «диск» — занятость диска",
    "",
    "С подтверждением (спрошу «да»):",
    "• «исправить» — диагностика + автофикс (restart)",
    "• «сделай <задача>» / «обнови <сайт>» — задача LLM-агенту",
    "• «да» — подтвердить выполнение, «нет» — отмена",
    "",
    "• «помощь» — этот список",
  ].join("\n");
}

// ---------------------------------------------------------------------------
//  Главный цикл: Long Poll + очередь обработки
// ---------------------------------------------------------------------------
let queue = Promise.resolve();
function enqueue(fn) {
  queue = queue.then(fn, fn);
  return queue;
}

async function main() {
  console.log(`[vk-listener] started, admin=${ADMIN_ID}`);
  let lp = await getLongPollServer();
  let ts = loadState().ts || Number(lp.ts);
  let consecutiveFails = 0;

  while (true) {
    try {
      const res = await longPollCheck(lp.server, lp.key, ts);
      if (res.failed) {
        console.log("[vk-listener] longpoll failed: " + res.failed + " — re-fetching server");
        lp = await getLongPollServer();
        ts = loadState().ts || Number(lp.ts);
        continue;
      }
      consecutiveFails = 0;
      ts = Number(res.ts);
      saveState({ ts });

      for (const upd of res.updates || []) {
        if (!Array.isArray(upd) || upd[0] !== 4) continue; // только message_new (mode=2)
        const flags = upd[2] || 0;
        // Флаг 1 (бит 0) = исходящее сообщение (наше). Пропускаем свои же ответы,
        // иначе listener зациклится: ответ → событие → снова ответ.
        if ((flags & 1) !== 0) {
          console.log("[vk-listener] own message, skipped (flags=" + flags + ")");
          continue;
        }
        const peerId = upd[3];
        const text = String(upd[6] || "");
        if (String(peerId) !== ADMIN_ID) {
          console.log(`[vk-listener] ignored msg from ${peerId}`);
          continue;
        }
        console.log(`[vk-listener] msg from admin: "${text}"`);
        enqueue(async () => {
          try {
            const reply = await handleMessage(text);
            const r = await sendToAdmin(reply);
            console.log(`[vk-listener] replied, messageId=${r}`);
          } catch (e) {
            console.error("[vk-listener] handler error:", e.message);
            try {
              await sendToAdmin("⚠️ Ошибка обработки: " + e.message);
            } catch {}
          }
        });
      }
    } catch (e) {
      consecutiveFails++;
      console.error("[vk-listener] poll error:", e.message, `(fail ${consecutiveFails})`);
      if (consecutiveFails > 5) {
        console.error("[vk-listener] too many failures — re-fetching longpoll server");
        try {
          lp = await getLongPollServer();
          ts = loadState().ts || Number(lp.ts);
        } catch {}
        consecutiveFails = 0;
      }
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error("[vk-listener] fatal:", e.message);
    process.exit(1);
  });
}

module.exports = { handleMessage, sendToAdmin, runHealth, runAgentBridge, executeApproved, logAction };
