#!/usr/bin/env node
/**
 * Приёмочный набор задач для ИИ-агента (п. 1.5 плана docs/PLAN_AI_IDE.md).
 *
 * Проверяет главное обещание продукта: после задачи в проекте РЕАЛЬНО
 * меняются файлы, а не появляется описание. Каждая задача:
 *   1) отправляется в /api/agent/run с проектом → 202 + taskId (durable);
 *   2) скрипт опрашивает /api/agent/tasks/:id до completed/failed;
 *   3) после завершения проверяются файлы (mtime) и содержимое каталога;
 *   4) пишется PASS/FAIL, стоимость, время.
 *
 * Запуск (нужны креды):
 *   NB_EMAIL=... NB_PW=... node scripts/agent-acceptance.js [--all] [--project=<id>]
 *
 * По умолчанию — 5 быстрых задач (~0,5 ₽ каждая). --all — все 10.
 */
const path = require('node:path');
const fs = require('node:fs');

const BASE = process.env.NB_BASE || 'https://neobrain.site';
const EMAIL = process.env.NB_EMAIL;
const PW = process.env.NB_PW;

const TASKS = [
  { id: 'static-page', prompt: 'Создай файл about.html: простую страницу с заголовком «О нас» и абзацем текста.', expect: /\.html$/i },
  { id: 'css-file', prompt: 'Создай файл styles.css с базовыми стилями: body, h1, кнопка .btn.', expect: /\.css$/i },
  { id: 'js-script', prompt: 'Создай файл utils.js с функцией sum(a,b) и коротким примером вызова.', expect: /\.js$/i },
  { id: 'python-script', prompt: 'Создай файл rename_files.py: скрипт переименовывает файлы в папке по шаблону.', expect: /\.py$/i },
  { id: 'readme', prompt: 'Создай README.md с описанием проекта и структурой файлов.', expect: /\.md$/i },
  { id: 'fix-typo', prompt: 'Открой index.html и исправь заголовок h1 на «Мой проект».', expect: /\.html$/i },
  { id: 'form', prompt: 'Добавь в index.html форму обратной связи: поля имя, email, кнопка отправки.', expect: /\.html$/i },
  { id: 'csv', prompt: 'Создай data.csv с тремя строками: name,email и две записи.', expect: /\.csv$/i },
  { id: 'json', prompt: 'Создай config.json с настройками приложения (name, version, features).', expect: /\.json$/i },
  { id: 'tests', prompt: 'Создай test_utils.js с простым тестом для функции sum.', expect: /\.js$/i },
];

function snapshot(dir) {
  const out = {};
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else out[path.relative(dir, full)] = fs.statSync(full).mtimeMs;
    }
  })(dir);
  return out;
}

function diffSnapshots(before, after) {
  const added = Object.keys(after).filter((k) => !(k in before));
  const changed = Object.keys(after).filter((k) => k in before && after[k] !== before[k]);
  return { added, changed };
}

(async () => {
  if (!EMAIL || !PW) { console.error('нужны NB_EMAIL и NB_PW'); process.exit(1); }
  const all = process.argv.includes('--all');
  const projectArg = (process.argv.find((a) => a.startsWith('--project=')) || '').split('=')[1] || '';
  const sitesRoot = process.env.SITES_ROOT || '/opt/neobrain/deployed-sites';

  const cookie = [];
  async function req(url, opts = {}) {
    const r = await fetch(BASE + url, {
      ...opts,
      headers: { ...(opts.headers || {}), cookie: cookie.join('; ') },
      redirect: 'manual',
    });
    const setCookie = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
    for (const c of setCookie) cookie.push(c.split(';')[0]);
    return r;
  }

  const csrf = () => (cookie.find((c) => c.startsWith('csrf=')) || '').split('=')[1] || '';

  // CSRF — double-submit cookie. Первый POST без предварительного GET всегда
  // получает 403 «CSRF-токен неверный» (куки ещё нет), из-за чего скрипт
  // раньше не мог даже войти. GET страницы выдаёт куку csrf, дальше шлём её
  // заголовком — как это делает браузер (см. nbFetch в common.js).
  await req('/neobrain/login');

  // логин
  const loginRes = await req('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() },
    body: JSON.stringify({ email: EMAIL, password: PW }),
  });
  if (loginRes.status >= 400) {
    const body = await loginRes.text().catch(() => '');
    console.error(`логин не удался: ${loginRes.status} ${body.slice(0, 200)}`);
    process.exit(1);
  }

  let projectId = projectArg;
  if (!projectId) {
    const r = await req('/api/projects');
    const d = await r.json().catch(() => ({}));
    projectId = (d.projects || [])[0] && d.projects[0].id;
  }
  if (!projectId) {
    // У нового аккаунта проектов нет — создаём приёмочный проект через API
    // (тот же путь, что кнопка «Новый проект»), иначе проверять нечего.
    const r = await req('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() },
      body: JSON.stringify({ name: 'Приёмка агента ' + new Date().toISOString().slice(0, 16) }),
    });
    const d = await r.json().catch(() => ({}));
    projectId = d.project && d.project.id;
    if (!projectId) {
      console.error(`не удалось создать проект: ${r.status} ${JSON.stringify(d).slice(0, 200)}`);
      process.exit(1);
    }
    console.log(`создан проект: ${projectId}`);
  }

  const dir = path.join(sitesRoot, projectId);
  console.log(`проект: ${projectId}`);
  console.log(`каталог: ${dir}${fs.existsSync(dir) ? '' : ' (недоступен локально — проверка по API)'}`);

  const list = all ? TASKS : TASKS.slice(0, 5);
  const results = [];

  for (const t of list) {
    const before = fs.existsSync(dir) ? snapshot(dir) : {};
    const started = Date.now();
    let text = '', cost = null;
    let httpStatus = null;
    let apiError = '';
    let completed = null;
    let changedFiles = [];
    try {
      const r = await req('/api/agent/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() },
        body: JSON.stringify({ instruction: t.prompt, projectId }),
      });
      httpStatus = r.status;
      let d = await r.json().catch(() => ({}));
      // Durable-путь: 202 + taskId, ждём терминального статуса опросом.
      if (httpStatus === 202 && d.taskId) {
        const deadline = Date.now() + 10 * 60 * 1000;
        while (Date.now() < deadline) {
          const tr = await req(`/api/agent/tasks/${d.taskId}`);
          const td = await tr.json().catch(() => ({}));
          if (td.task) d = td.task;
          if (['completed', 'failed', 'cancelled'].includes(d.status)) break;
          await new Promise((res) => setTimeout(res, 2000));
        }
      }
      text = String(d.result || d.text || '');
      cost = d.costRub != null ? d.costRub : null;
      completed = d.status ? d.status === 'completed' : (typeof d.completed === 'boolean' ? d.completed : null);
      changedFiles = Array.isArray(d.changedFiles) ? d.changedFiles : [];
      if (httpStatus >= 400) apiError = d.error || ('HTTP ' + httpStatus);
      if (d.error) apiError = d.error;
      if (d.status === 'failed' || d.status === 'cancelled') apiError = d.result || d.status;
    } catch (e) {
      results.push({ id: t.id, pass: false, why: 'ошибка запроса: ' + e.message });
      continue;
    }
    const after = fs.existsSync(dir) ? snapshot(dir) : {};
    const { added, changed } = diffSnapshots(before, after);
    const touched = [...added, ...changed].filter((f) => t.expect.test(f));
    const pass = touched.length > 0;
    results.push({
      id: t.id, pass, httpStatus, completed, changedFiles,
      why: pass ? touched.slice(0, 3).join(', ') : (apiError || 'файлы не изменились'),
      ms: Date.now() - started, cost,
      replied: text.slice(0, 60).replace(/\s+/g, ' '),
    });
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${t.id.padEnd(14)} ${pass ? touched.slice(0, 2).join(', ') : 'нет изменений файлов (' + (apiError || 'HTTP ' + httpStatus) + ')'}` +
      (completed === false ? '  [completed=false]' : '') +
      (cost != null ? `  ${cost} ₽` : ''));
  }

  const ok = results.filter((r) => r.pass).length;
  const totalCost = results.reduce((s, r) => s + (Number(r.cost) || 0), 0);
  console.log(`\nИтого: ${ok}/${results.length} задач создали файлы. Стоимость: ${totalCost.toFixed(4)} ₽`);
  const outFile = process.env.NB_REPORT
    || path.join(__dirname, '..', 'docs', 'audit-shots', 'agent-acceptance.json');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify({ date: new Date().toISOString(), projectId, results }, null, 2));
  console.log('отчёт:', outFile);
  process.exit(ok === results.length ? 0 : 1);
})();
