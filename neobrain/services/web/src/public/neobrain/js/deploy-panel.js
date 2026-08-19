// =============================================================================
//  ИИ-агент → сайт → GitHub. Плотная связка чата с деплоем и GitHub — ядро идеи
//  NeoBrain: «в чате сделали → взяли и развернули сайт».
//
//  1. СЭЙВ-БАР под каждым ответом ИИ. Сигнал завершения ответа — кнопка
//     «Копировать» (в chat.js после стрима у неё появляются data-text и
//     видимость). Из текста ответа вытаскиваем ```файлы```, даём поправить
//     пути, сохраняем в проект (PUT /api/projects/:id/file) и разворачиваем
//     (POST /api/projects/:id/deploy-local) с живым статусом.
//
//  2. ПАНЕЛЬ «🚀» в шапке чата: выбрать/создать проект, развернуть, статус.
//
//  3. GITHUB: подключение (OAuth или PAT), список репозиториев, «Запушить и
//     развернуть» (POST /api/github/push) → файлы проекта в GitHub + автодеплой.
//
//  Модуль самодостаточный: chat.js не трогаем. Используем nbFetch/escapeHtml
//  из common.js (грузится в foot.ejs; на DOMContentLoaded уже доступен).
// =============================================================================
(function () {
  "use strict";

  const CS = window.CHAT_SETTINGS || {};
  const LOGGED_IN = Boolean(CS.loggedIn);
  const $ = (id) => document.getElementById(id);

  let projectsCache = null; // [{id,name,status,deployUrl}] — кэш списка проектов
  let messagesEl = null;    // #agentMessages, для вставки сэйв-баров

  // --- мелкие помощники ------------------------------------------------------
  function setStatus(el, html, cls, base) {
    if (!el) return;
    el.innerHTML = html;
    el.className = (base || "agent-savebar-status") + (cls ? " " + cls : "");
  }

  function humanSize(bytes) {
    if (bytes < 1024) return bytes + " Б";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " КБ";
    return (bytes / (1024 * 1024)).toFixed(1) + " МБ";
  }

  // nbFetch уже добавляет CSRF-заголовок и Content-Type; здесь — только JSON.
  async function api(url, opts) {
    const res = await nbFetch(url, opts);
    let data = null;
    try { data = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok) {
      throw new Error((data && data.error) || "HTTP " + res.status);
    }
    return data;
  }

  // --- парсинг файлов из ответа ИИ -------------------------------------------
  const LANG_EXT = {
    html: "index.html", htm: "index.html", xml: "index.xml",
    css: "style.css", scss: "style.scss", sass: "style.sass", less: "style.less",
    js: "script.js", jsx: "App.jsx", ts: "script.ts", tsx: "App.tsx",
    mjs: "script.mjs", cjs: "script.cjs",
    py: "main.py", rb: "main.rb", go: "main.go", rs: "main.rs", java: "Main.java",
    php: "index.php", sql: "schema.sql",
    sh: "script.sh", bash: "script.sh", zsh: "script.sh",
    json: "config.json", yaml: "config.yaml", yml: "config.yml", toml: "config.toml",
    md: "README.md", markdown: "README.md", txt: "readme.txt",
  };
  // Блоки-«не-файлы» (лог консоли, вывод команд, диффы) — в проект не сохраняем.
  const SKIP_LANGS = new Set([
    "diff", "patch", "console", "text", "plaintext", "output", "log",
    "terminal", "shell-session", "session", "http",
  ]);

  function inferPath(lang, content) {
    // Явное имя файла в первом комментарии блока: <!-- index.html -->, // app.js,
    // /* styles.css */, # main.py — автор ответа часто сам подсказывает путь.
    const c = content.slice(0, 240);
    const m = c.match(
      /<!--\s*([\w.\-/]+)\s*-->|\/\/\s*([\w.\-/]+\.\w+)\s*|\/\*\s*([\w.\-/]+\.\w+)\s*\*\/|#\s*([\w.\-/]+\.\w+)\s*/
    );
    if (m) return (m[1] || m[2] || m[3] || m[4] || "").trim();
    const base = LANG_EXT[String(lang).toLowerCase()];
    if (base) return base;
    return "file.txt";
  }

  function parseFiles(text) {
    const re = /```([\w.\-/+#]*)\s*\n([\s\S]*?)```/g;
    const out = [];
    const used = new Set();
    let m;
    while ((m = re.exec(text))) {
      const lang = (m[1] || "").trim();
      if (SKIP_LANGS.has(String(lang).toLowerCase())) continue;
      const content = m[2].replace(/\s+$/, "");
      if (!content.trim()) continue;
      const basePath = inferPath(lang, content);
      // Уникализация пути: второй index.html → index-2.html и т.д.
      let candidate = basePath;
      let n = 2;
      while (used.has(candidate)) {
        const dot = basePath.lastIndexOf(".");
        candidate = dot > 0 ? basePath.slice(0, dot) + "-" + n + basePath.slice(dot) : basePath + "-" + n;
        n += 1;
      }
      used.add(candidate);
      out.push({ path: candidate, content, lang });
    }
    return out;
  }

  // --- проекты (кэш) ---------------------------------------------------------
  async function fetchProjects() {
    if (projectsCache) return projectsCache;
    const d = await api("/api/projects");
    projectsCache = d.projects || [];
    return projectsCache;
  }

  async function loadProjectsInto(sel, newProj) {
    try {
      const projects = await fetchProjects();
      sel.innerHTML =
        '<option value="">Новый проект…</option>' +
        projects
          .map((p) =>
            '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.name) +
            (p.status ? " (" + escapeHtml(p.status) + ")" : "") + "</option>"
          )
          .join("");
      if (newProj) newProj.hidden = sel.value !== "";
    } catch (e) {
      sel.innerHTML = '<option value="">Нет доступа — войдите в аккаунт</option>';
      if (newProj) newProj.hidden = false;
    }
  }

  async function ensureProject(sel, newProjInput) {
    if (sel.value && sel.value !== "__loading") return sel.value;
    const name = (newProjInput && newProjInput.value || "").trim();
    if (!name) throw new Error("no-name");
    const d = await api("/api/projects", { method: "POST", body: JSON.stringify({ name }) });
    projectsCache = null;
    return d.project.id;
  }

  // --- живой статус деплоя ---------------------------------------------------
  function pollStatus(projectId, statusEl, onDone, base) {
    const startedAt = Date.now();
    const timer = setInterval(async () => {
      try {
        const d = await api("/api/projects/" + projectId + "/status");
        const p = d.project || {};
        if (p.status === "live") {
          clearInterval(timer);
          setStatus(
            statusEl,
            '✅ Сайт опубликован: <a class="agent-savebar-link" href="/p/' +
              encodeURIComponent(projectId) + '/" target="_blank" rel="noopener">открыть сайт →</a>',
            "ok", base
          );
          if (onDone) onDone();
          return;
        }
        if (p.status === "error") {
          clearInterval(timer);
          setStatus(statusEl, "❌ Ошибка деплоя: " + escapeHtml(p.lastError || "неизвестно"), "err", base);
          if (onDone) onDone();
          return;
        }
        setStatus(statusEl, "⏳ Деплой… (" + escapeHtml(p.status || "deploying") + ")", "", base);
      } catch (e) {
        // сеть/сервер моргнули — просто продолжаем ждать
      }
      if (Date.now() - startedAt > 60000) {
        clearInterval(timer);
        setStatus(statusEl, "⏳ Деплой идёт дольше обычного — проверьте позже в панели «🚀».", "", base);
        if (onDone) onDone();
      }
    }, 1500);
  }

  // ===========================================================================
  //  СЭЙВ-БАР под ответами ИИ.
  //  Навешиваемся на готовые ответы: сигнал — кнопка «Копировать» с data-text.
  // ===========================================================================
  function initSaveBars() {
    messagesEl = $("agentMessages");
    if (!messagesEl) return;

    const processed = new WeakSet();

    function maybeAttach(node) {
      if (!node || node.nodeType !== 1) return;
      const msg = node.classList && node.classList.contains("agent-msg")
        ? node
        : (node.closest ? node.closest(".agent-msg") : null);
      if (!msg || !msg.classList || !msg.classList.contains("agent-msg-ai")) return;
      if (processed.has(msg)) return;
      const copyBtn = msg.querySelector(".agent-copy");
      if (!copyBtn || copyBtn.hidden || !copyBtn.dataset.text) return;
      processed.add(msg);
      attachSaveBar(msg, copyBtn.dataset.text);
    }

    const obs = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === "childList") {
          m.addedNodes.forEach(maybeAttach);
        } else if (m.type === "attributes") {
          maybeAttach(m.target);
        }
      }
    });
    obs.observe(messagesEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "data-text"],
    });

    // История, восстановленная при перезагрузке страницы (copy-кнопки там
    // скрыты, но data-text есть) — привязываем сэйв-бар и для неё.
    messagesEl.querySelectorAll(".agent-msg-ai").forEach((msg) => {
      if (processed.has(msg)) return;
      const copyBtn = msg.querySelector(".agent-copy");
      if (copyBtn && copyBtn.dataset.text) {
        processed.add(msg);
        attachSaveBar(msg, copyBtn.dataset.text);
      }
    });
  }

  function attachSaveBar(msg, fullText) {
    // Гостю — подсказка: деплой доступен после регистрации.
    if (!LOGGED_IN) {
      const hint = document.createElement("div");
      hint.className = "agent-savebar agent-savebar-guest";
      hint.innerHTML =
        '💾 <b>Сохранить в проект и развернуть</b> — доступно после ' +
        '<a href="/neobrain/login">регистрации</a> (бесплатно): соберите сайт в чате и выложите его одной кнопкой.';
      messagesEl.insertBefore(hint, msg.nextSibling);
      return;
    }

    const files = parseFiles(fullText);
    if (!files.length) return; // кода в ответе нет — сэйв-бар не нужен

    const bar = document.createElement("div");
    bar.className = "agent-savebar";

    const title = document.createElement("div");
    title.className = "agent-savebar-title";
    title.textContent = "🚀 Сохранить в проект и развернуть сайт";
    bar.appendChild(title);

    // Список файлов: путь (редактируемый) + размер.
    const filesBox = document.createElement("div");
    filesBox.className = "agent-savebar-files";
    files.forEach((f, i) => {
      const row = document.createElement("div");
      row.className = "agent-savefile";
      row.dataset.idx = String(i);
      const input = document.createElement("input");
      input.className = "agent-savefile-path";
      input.value = f.path;
      input.spellcheck = false;
      const size = document.createElement("span");
      size.className = "agent-savefile-size";
      size.textContent = humanSize(f.content.length);
      row.appendChild(input);
      row.appendChild(size);
      filesBox.appendChild(row);
    });
    bar.appendChild(filesBox);

    // Проект: выбрать существующий или создать новый.
    const projRow = document.createElement("div");
    projRow.className = "agent-savebar-proj";
    const sel = document.createElement("select");
    sel.className = "agent-savebar-select";
    sel.appendChild(new Option("Новый проект…", ""));
    sel.appendChild(new Option("Загрузка проектов…", "__loading"));
    const newProj = document.createElement("input");
    newProj.className = "agent-savebar-newproj";
    newProj.placeholder = "Имя нового проекта";
    newProj.hidden = false;
    projRow.appendChild(sel);
    projRow.appendChild(newProj);
    bar.appendChild(projRow);

    // Кнопки + статус.
    const actions = document.createElement("div");
    actions.className = "agent-savebar-actions";
    const runBtn = document.createElement("button");
    runBtn.type = "button";
    runBtn.className = "btn";
    runBtn.textContent = "💾 Сохранить и развернуть";
    const ghBtn = document.createElement("button");
    ghBtn.type = "button";
    ghBtn.className = "btn-ghost";
    ghBtn.textContent = "🐙 Плюс запушить в GitHub";
    const status = document.createElement("div");
    status.className = "agent-savebar-status";
    actions.appendChild(runBtn);
    actions.appendChild(ghBtn);
    actions.appendChild(status);
    bar.appendChild(actions);

    messagesEl.insertBefore(bar, msg.nextSibling);

    loadProjectsInto(sel, newProj);
    sel.addEventListener("change", () => { newProj.hidden = sel.value !== ""; });

    async function saveAll(projectId) {
      const rows = Array.from(filesBox.querySelectorAll(".agent-savefile"));
      const seen = new Set();
      let saved = 0;
      for (const row of rows) {
        const pathVal = row.querySelector(".agent-savefile-path").value.trim();
        if (!pathVal || seen.has(pathVal)) continue;
        seen.add(pathVal);
        const idx = Number(row.dataset.idx);
        await api("/api/projects/" + projectId + "/file", {
          method: "PUT",
          body: JSON.stringify({ path: pathVal, content: files[idx].content }),
        });
        saved += 1;
      }
      return saved;
    }

    async function runFlow(flow) {
      runBtn.disabled = true;
      ghBtn.disabled = true;
      try {
        const projectId = await ensureProject(sel, newProj);
        setStatus(status, "Сохраняю файлы в проект…");
        const saved = await saveAll(projectId);
        if (!saved) throw new Error("Нечего сохранять — заполните пути файлов.");
        if (flow === "github") {
          setStatus(status, "✓ Сохранено (" + saved + "). Пушу в GitHub и разворачиваю…");
          await api("/api/github/push", { method: "POST", body: JSON.stringify({ projectId }) });
        } else {
          setStatus(status, "✓ Файлов: " + saved + ". Ставлю деплой…");
          await api("/api/projects/" + projectId + "/deploy-local", { method: "POST" });
        }
        pollStatus(projectId, status, () => {
          runBtn.disabled = false;
          ghBtn.disabled = false;
        });
      } catch (e) {
        if (e.message !== "no-name") setStatus(status, "⚠️ " + escapeHtml(e.message), "err");
        runBtn.disabled = false;
        ghBtn.disabled = false;
      }
    }

    runBtn.addEventListener("click", () => runFlow("local"));
    ghBtn.addEventListener("click", () => runFlow("github"));
  }

  // ===========================================================================
  //  ПАНЕЛЬ «🚀» в шапке чата: проект/деплой + GitHub.
  // ===========================================================================
  function initDeployPanel() {
    const btn = $("deployPanelBtn");
    const panel = $("agentDeploy");
    if (!btn || !panel) return;

    btn.addEventListener("click", () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) renderDeployPanel();
    });

    if (!LOGGED_IN) {
      panel.innerHTML =
        '<div class="agent-deploy-note">🚀 Деплой сайтов и GitHub доступны после ' +
        '<a href="/neobrain/login">регистрации</a> — бесплатно. Соберите сайт в чате ' +
        "(файлы появятся в ответе), затем выложите его одной кнопкой.</div>";
      return;
    }

    const refreshBtn = $("deployRefreshBtn");
    const runBtn = $("deployRunBtn");
    const disconnectBtn = $("githubDisconnectBtn");
    if (refreshBtn) refreshBtn.addEventListener("click", () => renderDeployPanel());
    if (runBtn) runBtn.addEventListener("click", onDeployRun);
    const genBtn = $("genSiteBtn");
    if (genBtn) genBtn.addEventListener("click", onGenSite);
    if (disconnectBtn) {
      disconnectBtn.addEventListener("click", async () => {
        try {
          await api("/api/github/disconnect", { method: "POST" });
          renderGithub();
        } catch (e) { /* ignore */ }
      });
    }
  }

  async function renderDeployPanel() {
    const sel = $("deployProjectSelect");
    const status = $("deployStatus");
    if (sel) await loadProjectsInto(sel, $("deployNewProjectName"));
    if (status) status.textContent = "";
    renderGithub();
  }

  async function onDeployRun() {
    const sel = $("deployProjectSelect");
    const newProj = $("deployNewProjectName");
    const status = $("deployStatus");
    const runBtn = $("deployRunBtn");
    if (!sel || !status || !runBtn) return;
    runBtn.disabled = true;
    try {
      const projectId = await ensureProject(sel, newProj);
      setStatus(status, "⏳ Ставлю деплой…", "", "agent-deploy-status");
      await api("/api/projects/" + projectId + "/deploy-local", { method: "POST" });
      pollStatus(projectId, status, () => { runBtn.disabled = false; }, "agent-deploy-status");
    } catch (e) {
      setStatus(
        status,
        e.message === "no-name"
          ? "Выберите проект или введите имя нового."
          : "⚠️ " + escapeHtml(e.message),
        "err", "agent-deploy-status"
      );
      runBtn.disabled = false;
    }
  }

  // --- «✨ Создать сайт по описанию»: LLM → файлы в проект → деплой -----------
  async function onGenSite() {
    const sel = $("deployProjectSelect");
    const newProj = $("deployNewProjectName");
    const descEl = $("genSiteDescription");
    const status = $("genSiteStatus");
    const genBtn = $("genSiteBtn");
    if (!sel || !status || !genBtn || !descEl) return;
    const description = descEl.value.trim();
    if (description.length < 3) {
      setStatus(status, "Опишите сайт хотя бы в пару слов.", "err", "agent-deploy-status");
      return;
    }
    genBtn.disabled = true;
    try {
      const projectId = await ensureProject(sel, newProj);
      setStatus(status, "⏳ ИИ собирает сайт… обычно 30–60 сек", "", "agent-deploy-status");
      const d = await api("/api/projects/" + projectId + "/generate", {
        method: "POST",
        body: JSON.stringify({ description }),
      });
      // Ссылка на живой результат появляется СРАЗУ после генерации: файлы уже
      // записаны в SITES_ROOT/<id> и доступны по /p/<id>/ (deployProxy),
      // worker добавляет watermark и завершает публикацию в фоне.
      const siteUrl = "/p/" + encodeURIComponent(projectId) + "/";
      setStatus(
        status,
        "✓ Сгенерировано: <b>" + escapeHtml(d.name || projectId) + "</b> — файлов: " +
          (d.files || []).length + " · модель: " + escapeHtml(d.model || "—") +
          (d.costRub != null ? " · стоимость: " + d.costRub.toFixed(3) + " ₽" : "") +
          '.<br><a class="agent-savebar-link" href="' + siteUrl +
          '" target="_blank" rel="noopener">🌐 Открыть живой сайт →</a>' +
          "<br><small>neobrain.site" + siteUrl + "</small><br>Разворачиваю…",
        "ok", "agent-deploy-status"
      );
      pollStatus(projectId, status, () => { genBtn.disabled = false; }, "agent-deploy-status");
    } catch (e) {
      setStatus(status, "⚠️ " + escapeHtml(e.message), "err", "agent-deploy-status");
      genBtn.disabled = false;
    }
  }

  // --- GitHub: статус, OAuth/PAT, репозитории, пуш ---------------------------
  async function renderGithub() {
    const ghStatus = $("githubStatus");
    const body = $("githubBody");
    const connect = $("githubConnect");
    if (!ghStatus) return;

    let st;
    try {
      st = await api("/api/github/status");
    } catch (e) {
      ghStatus.textContent = "🐙 GitHub: " + e.message;
      return;
    }

    ghStatus.innerHTML = st.connected
      ? "🐙 Подключено: <b>" + escapeHtml(st.login || "—") + "</b>" +
        (st.name ? " (" + escapeHtml(st.name) + ")" : "")
      : "🐙 GitHub не подключён";

    body.hidden = !st.connected;
    connect.hidden = st.connected;
    if (connect.hidden) {
      renderGithubConnected();
      return;
    }

    // Не подключён: OAuth (если настроен на сервере) + PAT.
    const oauthBtn = $("githubOauthBtn");
    if (oauthBtn) {
      oauthBtn.onclick = async () => {
        try {
          const d = await api("/api/github/auth-url");
          location.href = d.url;
        } catch (e) {
          ghStatus.textContent = "⚠️ " + e.message;
        }
      };
    }
    const patForm = $("githubPatForm");
    if (patForm) {
      patForm.onsubmit = async (ev) => {
        ev.preventDefault();
        const input = $("githubPatInput");
        const msg = $("githubPatMsg");
        const t = (input && input.value.trim()) || "";
        if (!t) return;
        try {
          const d = await api("/api/github/token", {
            method: "POST",
            body: JSON.stringify({ token: t }),
          });
          if (input) input.value = "";
          if (msg) msg.textContent = "✓ Подключено: " + (d.login || "");
          renderGithub();
        } catch (e) {
          if (msg) msg.textContent = "⚠️ " + e.message;
        }
      };
    }
  }

  async function renderGithubConnected() {
    const repoSel = $("githubRepoSel");
    const repoStatus = $("githubRepoStatus");
    const pushBtn = $("githubPushBtn");
    const projSel = $("deployProjectSelect");
    if (!repoSel) return;
    try {
      const d = await api("/api/github/repos");
      const repos = d.repos || [];
      repoSel.innerHTML =
        '<option value="">Создать новый репозиторий…</option>' +
        repos
          .map((r) => '<option value="' + escapeHtml(r.full_name) + '">' + escapeHtml(r.full_name) + "</option>")
          .join("");
      if (repoStatus) repoStatus.textContent = "";
    } catch (e) {
      if (repoStatus) repoStatus.textContent = "⚠️ " + e.message;
    }

    if (pushBtn) {
      pushBtn.onclick = async () => {
        if (!projSel || !projSel.value) {
          if (repoStatus) repoStatus.textContent = "Сначала выберите проект в левой колонке.";
          return;
        }
        const payload = { projectId: projSel.value };
        if (repoSel.value) payload.repo = repoSel.value;
        pushBtn.disabled = true;
        try {
          const r = await api("/api/github/push", { method: "POST", body: JSON.stringify(payload) });
          if (repoStatus) {
            repoStatus.innerHTML =
              "✓ Запушено: <a href=\"" + escapeHtml(r.html_url) + '" target="_blank" rel="noopener">' +
              escapeHtml(r.repo) + "</a>. Деплой…";
          }
          pollStatus(projSel.value, repoStatus, () => { pushBtn.disabled = false; }, "agent-deploy-status");
        } catch (e) {
          if (repoStatus) repoStatus.textContent = "⚠️ " + e.message;
          pushBtn.disabled = false;
        }
      };
    }
  }

  // common.js грузится в foot.ejs после chat.js — ждём DOMContentLoaded,
  // чтобы nbFetch/escapeHtml были доступны, а DOM был готов.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      if (!window.nbFetch || !window.escapeHtml) return;
      initDeployPanel();
      initSaveBars();
    });
  } else {
    if (window.nbFetch && window.escapeHtml) {
      initDeployPanel();
      initSaveBars();
    }
  }
})();
