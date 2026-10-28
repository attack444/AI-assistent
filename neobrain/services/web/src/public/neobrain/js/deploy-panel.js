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
      
      // Показываем кнопку "+ Новый проект", если проектов нет
      const toggleBtn = $("deployToggleNewProjectBtn");
      if (toggleBtn) toggleBtn.style.display = projects.length === 0 ? "inline-block" : "none";
      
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
    // Гостю — просто не показываем savebar, чтобы не ломать верстку.
    // Кнопка "Войти" и так есть в шапке.
    if (!LOGGED_IN) {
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

    
    
    
    
  }

  // ===========================================================================
  //  ПАНЕЛЬ «🚀» в шапке чата: проект/деплой + GitHub.
  // ===========================================================================
  function initDeployPanel() {
    const btn = $("deployPanelBtn");
    const modal = $("deployModal");
    if (!btn || !modal) return;

    btn.addEventListener("click", () => {
      modal.hidden = !modal.hidden;
      if (!modal.hidden) renderDeployPanel();
    });

    // Новые обработчики для кнопок в модалке
    const _deployBtn = $("deployRunBtn");
    const _refreshBtn = $("deployRefreshBtn");
    const _projSel = $("deployProjectSelect");
    const _deployStatus = $("deployStatus");

    if (_refreshBtn) {
      _refreshBtn.addEventListener("click", () => renderDeployPanel());
    }

    // Кнопка "+ Новый проект" (показывает поле для ввода)
    const toggleBtn = $("deployToggleNewProjectBtn");
    const newProjBlock = $("deployNewProjectBlock");
    if (toggleBtn && newProjBlock) {
      toggleBtn.addEventListener("click", () => {
        newProjBlock.style.display = newProjBlock.style.display === "none" ? "block" : "none";
        if (newProjBlock.style.display === "block") {
          const inp = $("deployNewProjectName");
          if (inp) inp.focus();
        }
      });
    }

    // Кнопка "Создать проект" (создает через API и обновляет селект)
    const createBtn = $("deployCreateProjectBtn");
    if (createBtn) {
      createBtn.addEventListener("click", async () => {
        const inp = $("deployNewProjectName");
        const name = (inp && inp.value.trim()) || "";
        if (!name) { if (window.showToast) showToast("Введите название проекта", "error"); return; }
        
        createBtn.disabled = true;
        try {
          const d = await api("/api/projects", { method: "POST", body: JSON.stringify({ name }) });
          if (d.project && d.project.id) {
            if (window.showToast) showToast("Проект создан: " + name, "success");
            if (inp) inp.value = "";
            if (newProjBlock) newProjBlock.style.display = "none";
            await renderDeployPanel();
            // Выбираем созданный проект
            const sel = $("deployProjectSelect");
            if (sel) sel.value = d.project.id;
          }
        } catch (e) {
          if (window.showToast) showToast("Ошибка: " + e.message, "error"); else alert("Ошибка");
        } finally {
          createBtn.disabled = false;
        }
      });
    }

    // ZIP-загрузка: multipart POST /api/projects/:id/deploy-zip → pollStatus
    const zipBtn = $("deployZipBtn");
    const zipInput = $("deployZipInput");
    const zipStatus = $("deployZipStatus");
    if (zipBtn && zipInput && zipStatus) {
      zipBtn.addEventListener("click", async () => {
        if (!_projSel || !_projSel.value) {
          zipStatus.textContent = "Сначала выберите проект";
          zipStatus.style.color = "#ff8a80";
          return;
        }
        const file = zipInput.files && zipInput.files[0];
        if (!file) {
          zipStatus.textContent = "Выберите ZIP-файл";
          zipStatus.style.color = "#ff8a80";
          return;
        }
        if (!/\.zip$/i.test(file.name)) {
          zipStatus.textContent = "Нужен файл .zip";
          zipStatus.style.color = "#ff8a80";
          return;
        }
        if (file.size > 50 * 1024 * 1024) {
          zipStatus.textContent = "Файл слишком большой (макс. 50 МБ)";
          zipStatus.style.color = "#ff8a80";
          return;
        }
        zipBtn.disabled = true;
        zipStatus.textContent = "Загрузка и распаковка...";
        zipStatus.style.color = "#7fe1f4";
        try {
          const fd = new FormData();
          fd.append("file", file);
          const r = await fetch("/api/projects/" + _projSel.value + "/deploy-zip", {
            method: "POST",
            body: fd,
            credentials: "include",
          });
          const d = await r.json();
          if (!r.ok) throw new Error(d.error || "ошибка загрузки");
          zipStatus.textContent = "✓ Загружено. Запускаю деплой (task: " + (d.task_id || "—") + ")";
          zipStatus.style.color = "#7fe1f4";
          zipInput.value = "";
          pollStatus(_projSel.value, zipStatus);
        } catch (e) {
          zipStatus.textContent = "⚠️ " + e.message;
          zipStatus.style.color = "#ff8a80";
        } finally {
          zipBtn.disabled = false;
        }
      });
    }

    if (_deployBtn) {
      _deployBtn.addEventListener("click", async () => {
        if (!_projSel || !_projSel.value) {
          if (_deployStatus) { _deployStatus.textContent = "Выберите проект"; _deployStatus.style.color = "#ff8a80"; }
          return;
        }
        _deployBtn.disabled = true;
        if (_deployStatus) { _deployStatus.textContent = "Ставлю деплой..."; _deployStatus.style.color = "#7fe1f4"; }
        if (window.showDeployLog) window.showDeployLog("Инициализация деплоя...", "info");
        try {
          const res = await api("/api/projects/" + _projSel.value + "/deploy-local", { method: "POST" });
          if (window.showDeployLog) window.showDeployLog("Сборка проекта запущена (Task ID: " + (res.task_id || "—") + ")", "success");
          if (_deployStatus) {
            _deployStatus.textContent = "✓ Деплой запущен (task: " + (res.task_id || "—") + ")";
            _deployStatus.style.color = "#7fe1f4";
          }
          pollStatus(_projSel.value, _deployStatus);
        } catch (e) {
          if (_deployStatus) { _deployStatus.textContent = "⚠️ " + e.message; _deployStatus.style.color = "#ff8a80"; }
          if (window.showDeployLog) window.showDeployLog("Ошибка деплоя: " + e.message, "error");
        } finally {
          _deployBtn.disabled = false;
        }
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

  
  // --- «✨ Создать сайт по описанию»: LLM → файлы в проект → деплой -----------
  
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

    // Кнопка «Отключить GitHub» — POST /api/github/disconnect
    const disconnectBtn = $("githubDisconnectBtn");
    if (disconnectBtn) {
      disconnectBtn.onclick = async () => {
        if (!confirm("Отключить GitHub? Push в репозитории работать не будет.")) return;
        disconnectBtn.disabled = true;
        try {
          await api("/api/github/disconnect", { method: "POST" });
          const st = { connected: false };
          renderGithub();
        } catch (e) {
          if (repoStatus) repoStatus.textContent = "⚠️ " + e.message;
          disconnectBtn.disabled = false;
        }
      };
    }

    if (pushBtn) {
      pushBtn.onclick = async () => {
        if (!projSel || !projSel.value) {
          if (window.showToast) showToast("Сначала выберите проект или создайте новый", "error");
          if (repoStatus) repoStatus.textContent = "⚠️ Проект не выбран";
          return;
        }
        const payload = { projectId: projSel.value };
        if (repoSel.value) payload.repo = repoSel.value;
        pushBtn.disabled = true;
        if (repoStatus) { repoStatus.textContent = "Пушим в GitHub..."; repoStatus.style.color = "#7fe1f4"; }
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
