// =============================================================================
//  ИИ-агент: живой диалог с памятью + вложения (файлы/свой проект) + markdown/
//  diff-вид ответа + личные настройки. Цель — удобный чат без инструкций:
//
//    - многоходовый диалог: история хранится в localStorage и переживает F5,
//      каждый запрос уходит с `history` → модель помнит контекст;
//    - настройки (модель, стиль, температура, память): для вошедших — на
//      сервере (PUT /api/agent/settings), для гостей — в localStorage, и
//      передаются в каждом запросе (`settings` в payload);
//    - стартовые подсказки-кнопки, «Копировать» у ответа, «Новый диалог»;
//    - Enter отправляет, Shift+Enter — перенос строки (как в мессенджерах);
//    - прозрачная цена: кнопка «Показать цену без отправки» и мета-строка
//      (модель · токены · стоимость) под каждым ответом.
//
//  ПРИМЕЧАНИЕ про порядок загрузки: common.js (nbFetch/escapeHtml) грузится
//  в foot.ejs ПОСЛЕ этого файла, поэтому вся логика обёрнута в boot() и
//  запускается на DOMContentLoaded — к этому моменту common.js уже выполнен.
// =============================================================================
(function () {
  "use strict";

  function boot() {
    const messagesEl = document.getElementById("agentMessages");
    const chipsEl = document.getElementById("agentChips");
    const instructionEl = document.getElementById("instruction");
    const diffPanelEl = document.getElementById("diffPanel");
    const diffTextEl = document.getElementById("diffText");
    const attachMenuEl = document.getElementById("attachMenu");
    const fileInputEl = document.getElementById("fileInput");
    const projectPickerEl = document.getElementById("projectPicker");
    const projectSelectEl = document.getElementById("projectSelect");
    const priceBadgeEl = document.getElementById("priceBadge");

    const CS = window.CHAT_SETTINGS || { loggedIn: false, settings: null, internal: {}, availableModels: [], paid: false };

    // --- Настройки чата (эффективные): сохранённые + внутренние дефолты. ---
    const STORAGE_KEY = "nb_agent_history";
    const PREFS_KEY = "nb_agent_prefs_guest";
    const HISTORY_MAX = 40; // совпадает с максимумом истории на сервере (agentController)

    const defaultPrefs = () => ({
      model: CS.internal.agentModel || "deepseek-chat",
      temperature: typeof CS.internal.temperature === "number" ? CS.internal.temperature : 0.7,
      tone: CS.internal.systemPreset || "assistant",
      dialogue: CS.internal.dialogueEnabled !== false,
    });

    function loadPrefs() {
      if (CS.loggedIn && CS.settings) return { ...defaultPrefs(), ...CS.settings };
      try {
        const raw = localStorage.getItem(PREFS_KEY);
        if (raw) return { ...defaultPrefs(), ...JSON.parse(raw) };
      } catch (e) { /* ignore */ }
      return defaultPrefs();
    }

    function savePrefsLocal() {
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(chatPrefs)); } catch (e) { /* ignore */ }
    }

    function loadHistory() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const a = JSON.parse(raw);
          return Array.isArray(a) ? a.slice(-HISTORY_MAX) : [];
        }
      } catch (e) { /* ignore */ }
      return [];
    }

    function saveHistory() {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(dialogHistory.slice(-HISTORY_MAX))); } catch (e) { /* ignore */ }
    }

    let chatPrefs = loadPrefs();
    let dialogHistory = loadHistory();

    // --- Приветствие + стартовые подсказки (показываются, пока диалог пуст). ---
    // Кнопки НЕ хардкодим: их отдаёт сервер (GET /api/agent/templates →
    // taskTemplates.json). Здесь только пустой контейнер, который заполнит
    // renderTemplates() при загрузке (с fallback-кнопками, если API недоступен).
        const WELCOME_HTML =
      '<div class="agent-welcome-hero" id="agentWelcome">' +
        '<div class="agent-welcome-icon">✨</div>' +
        '<h1 class="agent-welcome-title">Что создадим сегодня?</h1>' +
        '<p class="agent-welcome-subtitle">Выберите шаблон или опишите задачу своими словами. Нейросеть сгенерирует код, превью и поможет задеплоить сайт.</p>' +
        
        '<div class="template-gallery">' +
          '<div class="template-card" data-prompt="Создай современный лендинг для IT-услуг. Темная тема, неоновые акценты, блок с тарифами и формой заявки.">' +
            '<div class="template-icon">🚀</div>' +
            '<h3>Лендинг услуг</h3>' +
            '<p>Для фрилансеров и агентств</p>' +
          '</div>' +
          '<div class="template-card" data-prompt="Создай визитку для кофейни. Теплые тона, аппетитные фото (используй unsplash), меню и карта проезда.">' +
            '<div class="template-icon">☕</div>' +
            '<h3>Визитка</h3>' +
            '<p>Для кафе и ресторанов</p>' +
          '</div>' +
          '<div class="template-card" data-prompt="Создай интернет-магазин одежды. Каталог товаров, корзина, минималистичный дизайн, белый фон.">' +
            '<div class="template-icon">🛍️</div>' +
            '<h3>Магазин</h3>' +
            '<p>Для продажи товаров</p>' +
          '</div>' +
          '<div class="template-card" data-prompt="Создай личный блог разработчика. Покажи статьи, навыки, ссылки на GitHub и форму подписки.">' +
            '<div class="template-icon">👨‍💻</div>' +
            '<h3>Портфолио</h3>' +
            '<p>Для специалистов</p>' +
          '</div>' +
        '</div>' +
        
        '<p class="agent-welcome-hint">💡 Уже есть готовый код? Прикрепите ZIP через скрепку «📎».</p>' +
      "</div>";

    // Запасные кнопки на случай, если API с шаблонами вдруг недоступен:
    // чат не должен оставаться без подсказок.
    const FALLBACK_TEMPLATES = [
      { id: "fix-page", label: "💡 Почини ошибку на странице", prompt: "Почини ошибку на странице" },
      { id: "add-form", label: "📝 Добавь форму заявки", prompt: "Добавь форму заявки" },
      { id: "explain-code", label: "🤔 Объясни, что делает этот код", prompt: "Объясни, что делает этот код" },
      { id: "about-text", label: "✍️ Оформи текст для блока «О нас»", prompt: "Помоги оформить текст для блока «О нас»" },
    ];

    function templateButtonHtml(t) {
      const prompt = t.prompt || t.q || t.label || "";
      const label = t.label || t.q || "";
      return '<button type="button" class="agent-starter" data-q="' + escapeHtml(prompt) + '">' + escapeHtml(label) + "</button>";
    }

    // Загружаем шаблоны с сервера и рендерим кнопки по группам. Клик по кнопке
    // (обработчик ниже) заполняет поле и отправляет — для генеративных шаблонов
    // («лендинг для онлайн-школы») модель сама начнёт с уточняющих вопросов.
    // Контекстная подсказка: если 0 проектов — кнопка «Создать первый»,
    // если есть — «Выберите проект через 📎».
    async function loadOnboardingHint() {
      const box = document.getElementById("agentOnboardingHint");
      if (!box) return;
      try {
        const res = await nbFetch("/api/projects", { cache: "no-store" });
        if (!res.ok) return;
        const d = await res.json();
        const count = (d.projects || []).length;
        if (count === 0) {
          box.innerHTML =
            '<div class="agent-onboarding-cta">' +
              '<p>👋 У вас пока нет проектов. Создайте первый — это займёт 10 секунд.</p>' +
              '<button type="button" class="btn" id="agentCreateProjectBtn">+ Создать проект</button>' +
            '</div>';
          const btn = document.getElementById("agentCreateProjectBtn");
          if (btn) btn.addEventListener("click", () => {
            // Открываем модалку деплоя (🚀) — она уже содержит создание проекта
            const deployBtn = document.getElementById("deployPanelBtn");
            if (deployBtn) deployBtn.click();
          });
        } else {
          box.innerHTML =
            '<div class="agent-onboarding-cta">' +
              '<p>У вас <b>' + count + '</b> проект(ов). Выберите нужный через 📎 или создайте новый кнопкой 🚀.</p>' +
            '</div>';
        }
      } catch (e) {
        // Не блокируем чат, если API недоступен
      }
    }

    async function renderTemplates() {
      const box = document.getElementById("agentStarters");
      if (!box) return;
      const fallbackHtml = FALLBACK_TEMPLATES.map(templateButtonHtml).join("");
      try {
        const res = await nbFetch("/api/agent/templates", { cache: "no-store" });
        if (!res.ok) throw new Error();
        const d = await res.json();
        if (!d.ok || !Array.isArray(d.templates) || !d.templates.length) {
          box.innerHTML = fallbackHtml;
          return;
        }
        const groupLabel = new Map((Array.isArray(d.groups) ? d.groups : []).map((g) => [g.id, g.label]));
        const byGroup = new Map();
        d.templates.forEach((t) => {
          const list = byGroup.get(t.group) || [];
          list.push(t);
          byGroup.set(t.group, list);
        });
        let html = "";
        byGroup.forEach((list, gid) => {
          if (groupLabel.has(gid)) html += '<div class="agent-starters-group">' + escapeHtml(groupLabel.get(gid)) + "</div>";
          html += list.map(templateButtonHtml).join("");
        });
        box.innerHTML = html;
      } catch {
        box.innerHTML = fallbackHtml;
      }
    }


    // Загрузка истории из Sidebar (вызывается из ide-layout.js)
    window.loadChatFromHistory = function(instruction, result) {
      if (!instruction || !result) return;
      dialogHistory = [
        { role: "user", content: instruction },
        { role: "assistant", content: result }
      ];
      saveHistory();
      renderHistory();
      const msgs = document.getElementById("agentMessages");
      if (msgs) msgs.scrollTop = msgs.scrollHeight;
    };

    function renderHistory() {
      messagesEl.innerHTML = "";
      dialogHistory.forEach((m) => {
        if (m.role === "user") {
          addMsg("user", escapeHtml(m.content));
        } else if (m.role === "assistant") {
          const ai = addMsg("ai", "");
          const answer = document.createElement("div");
          answer.className = "agent-answer";
          answer.innerHTML = window.renderAgentAnswer(m.content);
          const copyBtn = makeCopyBtn();
          copyBtn.dataset.text = m.content;
          ai.append(answer, copyBtn);
        }
      });
      const starters = document.getElementById("agentStarters");
      if (starters) starters.hidden = true;
    }

    // «Повторить задачу» из кабинета: ?task=<id> → подставляем сохранённую
    // инструкцию в поле ввода и начинаем НОВЫЙ диалог (без старой истории).
    async function loadTaskToRepeat() {
      const taskId = new URLSearchParams(location.search).get("task");
      if (!taskId) return;
      if (dialogHistory.length) {
        dialogHistory = [];
        saveHistory();
      }
      try {
        const res = await nbFetch("/api/agent/tasks/" + encodeURIComponent(taskId));
        if (!res.ok) return;
        const d = await res.json();
        if (!d.ok || !d.task || !d.task.instruction) return;
        instructionEl.value = d.task.instruction;
        instructionEl.style.height = "auto";
        instructionEl.style.height = Math.min(instructionEl.scrollHeight, 200) + "px";
        if (d.task.projectId) {
          attachedProjectId = d.task.projectId;
          window.attachedProjectId = d.task.projectId;
          attachedProjectName = "из истории задач";
        }
        renderChips();
        instructionEl.focus();
      } catch (e) { /* не критично: пользователь просто введёт текст сам */ }
    }


    // Добавляет кнопки 'Копировать' к блокам кода
    function enhanceCodeBlocks(container) {
      if (!container) return;
      container.querySelectorAll('pre.md-code > code').forEach((codeBlock) => {
        const pre = codeBlock.parentElement;
        if (pre.parentElement && pre.parentElement.classList.contains('code-wrapper')) return;

        const wrapper = document.createElement('div');
        wrapper.className = 'code-wrapper';
        pre.parentNode.insertBefore(wrapper, pre);
        wrapper.appendChild(pre);

        const btn = document.createElement('button');
        btn.className = 'code-copy-btn';
        btn.innerHTML = '📋 Копировать';
        btn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(codeBlock.textContent);
            btn.innerHTML = '✅ Скопировано';
            btn.classList.add('copied');
            setTimeout(() => {
              btn.innerHTML = '📋 Копировать';
              btn.classList.remove('copied');
            }, 2000);
          } catch (e) {
            btn.innerHTML = '❌ Ошибка';
          }
        });
        wrapper.appendChild(btn);
      });
    }


    // Заполняем профиль
    const profileName = document.getElementById("ideProfileName");
    const profileAvatar = document.getElementById("ideProfileAvatar");
    const profileBalance = document.getElementById("ideProfileBalance");
    if (CS.loggedIn) {
      if (profileName) profileName.textContent = CS.userName || "Пользователь";
      if (profileAvatar) profileAvatar.textContent = (CS.userName || "U").charAt(0).toUpperCase();
      if (profileBalance) profileBalance.textContent = (CS.userBalance || 0).toFixed(2) + " ₽";
    }


    // Глобальная функция для очистки чата (внутри boot, чтобы видеть WELCOME_HTML)
    window.clearChatApp = function() {
      dialogHistory = [];
      saveHistory();
      attachedFiles = [];
      attachedProjectId = "";
      attachedProjectName = "";
      
      const msgsEl = document.getElementById("agentMessages");
      if (msgsEl) { msgsEl.innerHTML = WELCOME_HTML; msgsEl.scrollTop = 0; loadOnboardingHint(); }
      
      renderTemplates();
      renderChips();
      if (instructionEl) instructionEl.focus();
      
      // Безопасный сброс статус-бара
      const sModel = document.getElementById("statusModel");
      const sTokens = document.getElementById("statusTokens");
      const sCost = document.getElementById("statusCost");
      const sFill = document.getElementById("statusContextFill");
      if (sModel) sModel.textContent = "deepseek-chat";
      if (sTokens) sTokens.textContent = "0 / 64k";
      if (sCost) sCost.textContent = "0 ₽";
      if (sFill) sFill.style.width = "0%";
    };


    // ИИ доступен: баланс и лимиты проверяет сервер и возвращает понятную ошибку.
    const aiBanner = document.getElementById("aiOfflineBanner");
    if (aiBanner) aiBanner.style.display = "none";

    function bindQuickPrompts() {
    document.querySelectorAll("[data-quick-prompt]").forEach(function (b) {
      b.addEventListener("click", function () {
        var input = document.getElementById("instruction");
        if (!input) return;
        input.value = b.dataset.quickPrompt;
        input.focus();
        input.dispatchEvent(new Event("input"));
      });
    });
  }

  function initChat() {
      if (dialogHistory.length) renderHistory();
      else {
        messagesEl.innerHTML = WELCOME_HTML;
        renderTemplates(); // кнопки подтягиваются с сервера (async, с fallback)
        // Аналитика: «запуск чата» — начало воронки (Главная → Демо → Регистрация → Первая задача → Оплата).
        safeYmGoal("agent_chat_start");
        tmrGoal("agent_chat_start");
      }
      loadTaskToRepeat().then(applyUrlContext).catch(() => applyUrlContext());
      if (!instructionEl.value) instructionEl.focus();
    }

    // Стартовые подсказки: клик заполняет поле и сразу отправляет.
    messagesEl.addEventListener("click", (e) => {
      const st = e.target.closest(".agent-starter");
      if (!st || !st.dataset.q) return;
      instructionEl.value = st.dataset.q;
      instructionEl.style.height = "auto";
      instructionEl.style.height = Math.min(instructionEl.scrollHeight, 200) + "px";
      document.getElementById("agentForm").requestSubmit();
    });

    // --- Вспомогательные элементы сообщений. ---
    function addMsg(role, html) {
      // Удаляем Welcome Screen, если он есть, перед добавлением первого сообщения
      const welcome = document.getElementById("agentWelcome");
      if (welcome) welcome.remove();

      const div = document.createElement("div");
      div.className = "agent-msg agent-msg-" + role;
      if (html) div.innerHTML = html;
      messagesEl.appendChild(div);
      // Умный автоскролл
      const _isAtBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 100;
      if (_isAtBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
      return div;
    }

    // Phase 4.4: блок с замечаниями от sub-agent Reviewer.
    function renderSubagentReview(container, evt) {
      if (!container || !Array.isArray(evt.issues) || evt.issues.length === 0) return;
      const wrap = document.createElement("div");
      wrap.className = "subagent-review";
      const modelLabel = evt.model ? " <span class=\"sr-model\">(" + escapeHtml(evt.model) + ")</span>" : "";
      const pathLabel = evt.path ? " · " + escapeHtml(evt.path) : "";
      const n = evt.issues.length;
      const nLabel = n === 1 ? "1 замечание" : n < 5 ? n + " замечания" : n + " замечаний";
      let html = '<div class="subagent-review-header">🔍 Reviewer' + modelLabel + ': ' + nLabel + pathLabel + '</div>';
      html += evt.issues.map(function(i){
        const sev = (i.severity === "high" || i.severity === "medium" || i.severity === "low") ? i.severity : "medium";
        const sevClass = "sr-sev-" + sev;
        const line = i.line ? " <b>строка " + Number(i.line) + ":</b>" : "";
        const sugg = i.suggestion ? ' <span class="sr-suggest">→ ' + escapeHtml(i.suggestion) + '</span>' : "";
        return '<div class="subagent-review-issue"><span class="sr-sev ' + sevClass + '">' + sev + '</span>' + line + ' ' + escapeHtml(i.message) + sugg + '</div>';
      }).join("");
      wrap.innerHTML = html;
      container.appendChild(wrap);
      const atBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 100;
      if (atBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    // П.1.4: строка «что изменилось» после записи файла. Одна строка на путь,
    // повторные правки обновляют её, а не дублируются.
    function fmtBytes(n) {
      n = Number(n) || 0;
      if (n < 1024) return n + " Б";
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " КБ";
      return (n / (1024 * 1024)).toFixed(1) + " МБ";
    }

    function renderPatch(container, evt) {
      if (!container || !evt || !evt.path) return;
      container.hidden = false;
      if (!container._patchRows) container._patchRows = new Map();
      const key = String(evt.path);
      let row = container._patchRows.get(key);
      if (!row) {
        row = document.createElement("div");
        row.className = "agent-patch";
        row.innerHTML =
          '<span class="agent-patch-icon">📝</span>' +
          '<span class="agent-patch-path"></span>' +
          '<span class="agent-patch-meta"></span>';
        container.appendChild(row);
        container._patchRows.set(key, row);
      }
      const pathEl = row.querySelector(".agent-patch-path");
      pathEl.textContent = key;
      pathEl.title = key; // полный путь при наведении: в узком пузыре он с ellipsis
      const meta = row.querySelector(".agent-patch-meta");
      const before = Number(evt.beforeSize) || 0;
      const after = Number(evt.afterSize) || 0;
      const size = evt.created ? fmtBytes(after) : fmtBytes(before) + " → " + fmtBytes(after);
      const label = evt.created ? "создан" : "изменён";
      const d = Number(evt.deltaLines);
      let linesHtml = "";
      if (Number.isFinite(d) && d !== 0) {
        linesHtml =
          ' · <span class="' + (d > 0 ? "ap-add" : "ap-del") + '">' +
          (d > 0 ? "+" + d : "−" + Math.abs(d)) + " строк</span>";
      }
      meta.innerHTML = escapeHtml(label + " · " + size) + linesHtml;
      const atBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 100;
      if (atBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function makeCopyBtn() {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "agent-copy";
      b.textContent = "⧉ Копировать";
      b.hidden = true;
      b.addEventListener("click", () => {
        const txt = b.dataset.text || "";
        if (!txt) return;
        navigator.clipboard
          ?.writeText(txt)
          .then(() => {
            b.textContent = "✓ Скопировано";
            setTimeout(() => { b.textContent = "⧉ Копировать"; }, 1500);
          })
          .catch(() => {});
      });
      return b;
    }

    function renderChips() {
      const chips = [
        ...attachedFiles.map((f, i) => ({ label: "📄 " + f.name, onRemove: () => attachedFiles.splice(i, 1) && renderChips() })),
        ...(attachedProjectId ? [{ label: "📁 " + attachedProjectName, onRemove: () => { attachedProjectId = ""; attachedProjectName = ""; renderChips(); } }] : []),
      ];
      chipsEl.hidden = chips.length === 0;
      chipsEl.innerHTML = "";
      chips.forEach((c) => {
        const chip = document.createElement("span");
        chip.className = "agent-chip";
        chip.innerHTML = escapeHtml(c.label) + ' <button type="button" aria-label="Убрать">✕</button>';
        chip.querySelector("button").addEventListener("click", () => c.onRemove());
        chipsEl.appendChild(chip);
      });
    }

    let attachedFiles = []; // [{ name, content }]
    let attachedProjectId = "";
    window.attachedProjectId = "";
    let attachedProjectName = "";
    let projectsLoaded = false;

    // --- Автоувеличение textarea, как в обычных чатах. ---
    instructionEl.addEventListener("input", () => {
      instructionEl.style.height = "auto";
      instructionEl.style.height = Math.min(instructionEl.scrollHeight, 200) + "px";
    });
    // Enter отправляет, Shift+Enter — перенос строки. На сенсорных устройствах
    // Enter оставляем переносом строки (Shift там нет), отправка — кнопкой.
    const isCoarsePointer = window.matchMedia("(pointer: coarse)").matches;
    instructionEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !isCoarsePointer) {
        e.preventDefault();
        document.getElementById("agentForm").requestSubmit();
      }
    });

    // --- Кнопка "diff" — поле для ручного git diff. ---
    document.getElementById("diffToggleBtn").addEventListener("click", () => {
      diffPanelEl.hidden = !diffPanelEl.hidden;
      if (!diffPanelEl.hidden) diffTextEl.focus();
    });

    // --- Кнопка "📎" — меню вложений. ---
    document.getElementById("attachBtn").addEventListener("click", () => {
      attachMenuEl.hidden = !attachMenuEl.hidden;
    });
    document.getElementById("attachFileTrigger").addEventListener("click", () => fileInputEl.click());

    fileInputEl.addEventListener("change", async () => {
      const files = Array.from(fileInputEl.files || []).slice(0, 5 - attachedFiles.length);
      for (const file of files) {
        if (file.size > 50 * 1024) {
          addMsg("ai", "⚠️ Файл «" + escapeHtml(file.name) + "» больше 50 КБ — пропускаю (лимит на вложение).");
          continue;
        }
        const content = await file.text();
        attachedFiles.push({ name: file.name, content });
      }
      fileInputEl.value = "";
      attachMenuEl.hidden = true;
      renderChips();
    });

    document.getElementById("attachProjectTrigger").addEventListener("click", async () => {
      projectPickerEl.hidden = !projectPickerEl.hidden;
      if (projectPickerEl.hidden || projectsLoaded) return;
      projectsLoaded = true;
      try {
        const res = await nbFetch("/api/projects");
        if (!res.ok) throw new Error();
        const { projects } = await res.json();
        if (!projects || !projects.length) {
          projectSelectEl.innerHTML = '<option value="">Нет проектов — создайте на странице "Деплой"</option>';
          return;
        }
        projectSelectEl.innerHTML =
          '<option value="">Выберите проект…</option>' +
          projects.map((p) => '<option value="' + p.id + '">' + escapeHtml(p.name) + "</option>").join("");
      } catch {
        projectSelectEl.innerHTML = '<option value="">Не вошли в аккаунт — доступно после регистрации</option>';
      }
    });

    // Контекст из URL: онбординг передаёт проект и текст задачи.
    async function applyUrlContext() {
      const qp = new URLSearchParams(location.search);
      const prompt = qp.get("prompt");
      const projectId = qp.get("project");
      if (prompt) {
        instructionEl.value = prompt;
        instructionEl.style.height = "auto";
        instructionEl.style.height = Math.min(instructionEl.scrollHeight, 200) + "px";
      }
      if (!projectId) return;
      try {
        const res = await nbFetch("/api/projects");
        if (!res.ok) return;
        const { projects } = await res.json();
        // Ссылка могла вести на удалённый проект: не оставляем чат без
        // проекта (иначе IDE/проводник/превью пустые). Берём первый доступный.
        const proj = (projects || []).find((x) => x.id === projectId) || (projects || [])[0];
        if (!proj) return;
        if (proj.id !== projectId) {
          try {
            const u = new URL(location.href);
            u.searchParams.set("project", proj.id);
            history.replaceState(null, "", u);
          } catch (e) { /* ignore */ }
        }
        attachedProjectId = proj.id;
        window.attachedProjectId = proj.id;
        attachedProjectName = proj.name;
        window.dispatchEvent(new CustomEvent("projectSelected", { detail: { id: proj.id } }));
        projectSelectEl.innerHTML =
          '<option value="">Выберите проект…</option>' +
          (projects || []).map((x) => '<option value="' + x.id + '"' + (x.id === proj.id ? " selected" : "") + ">" + escapeHtml(x.name) + "</option>").join("");
        renderChips();
      } catch (e) { /* не блокируем чат */ }
    }

    // ГАРАНТИРОВАННОЕ применение ?project= (2026-10-30).
    // Раньше applyUrlContext вызывалась только в цепочке
    //   loadTaskToRepeat().then(applyUrlContext)
    // и при незавершённом промисах проект не подхватывался: в шапке оставалось
    // «Проект не выбран», чат отправлял запрос БЕЗ projectId, и агент не мог
    // создавать файлы (resolveOwnedRepoDir(null) → null). Теперь вызываем ещё
    // и по событию load — это не зависит от загрузки повторяемой задачи.
    window.addEventListener("load", function () {
      applyUrlContext();
    });

    // Публикация сайта из IDE: draft → live (очередь deploy).
    const publishBtn = document.getElementById("publishBtn");
    if (publishBtn) publishBtn.addEventListener("click", async () => {
      const pid = window.attachedProjectId || attachedProjectId;
      if (!pid) {
        addMsg("ai", "⚠️ Сначала выберите или создайте проект — публиковать пока нечего.");
        return;
      }
      const old = publishBtn.textContent;
      publishBtn.disabled = true;
      publishBtn.textContent = "Публикую…";
      try {
        const res = await nbFetch("/api/projects/" + pid + "/publish", { method: "POST" });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Не удалось опубликовать");
        if (d.already) addMsg("ai", "✅ Сайт уже опубликован.");
        else addMsg("ai", "🚀 Публикация запущена. Ссылка на сайт появится через несколько секунд — её можно открыть на странице «Мои сайты».");
      } catch (e) {
        addMsg("ai", "⚠️ " + (e.message || "Ошибка публикации"));
      } finally {
        publishBtn.disabled = false;
        publishBtn.textContent = old;
      }
    });

    projectSelectEl.addEventListener("change", () => {
      const opt = projectSelectEl.selectedOptions[0];
      if (!opt || !opt.value) return;
      attachedProjectId = opt.value;
      window.attachedProjectId = opt.value;
      window.dispatchEvent(new CustomEvent("projectSelected", { detail: { id: opt.value } }));
      attachedProjectName = opt.textContent;
      attachMenuEl.hidden = true;
      projectPickerEl.hidden = true;
      renderChips();
    });

    function currentPayload() {
      return {
        instruction: instructionEl.value.trim(),
        diffText: diffTextEl.value.trim() || undefined,
        attachments: attachedFiles.length ? attachedFiles : undefined,
        projectId: attachedProjectId || undefined,
      };
    }

    // --- Цена до запуска. ---
    // quoteBtn удален (кнопка убрана из HTML)

    // --- Стоп. ---
    let activeAbort = null;
    document.getElementById("stopBtn").addEventListener("click", () => {
      activeAbort?.abort();
    });

    // --- Отправка (диалог + настройки + вложения + diff). ---
    document.getElementById("agentForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = currentPayload();
      if (!payload.instruction) { instructionEl.focus(); return; }

      // Личные настройки на этот запрос (перекрывают сохранённые на сервере).
      payload.settings = {
        model: chatPrefs.model,
        temperature: chatPrefs.temperature,
        tone: chatPrefs.tone,
        dialogue: chatPrefs.dialogue,
      };
      // История диалога — только если память включена (экономит токены).
      if (chatPrefs.dialogue && dialogHistory.length) payload.history = dialogHistory.slice(-HISTORY_MAX);

      const runBtn = document.getElementById("runBtn");
      const stopBtn = document.getElementById("stopBtn");
      runBtn.disabled = true;
      runBtn.classList.add("loading");
      stopBtn.hidden = false;
      activeAbort = new AbortController();

      // Подсказки-кнопки больше не нужны — диалог пошёл.
      const starters = document.getElementById("agentStarters");
      if (starters) starters.hidden = true;

      // Пузырь пользователя — сразу видно, что отправили (включая вложения).
      const attachedNote = [
        ...attachedFiles.map((f) => "📄 " + f.name),
        ...(attachedProjectId ? ["📁 " + attachedProjectName] : []),
      ];
      addMsg(
        "user",
        escapeHtml(payload.instruction) +
          (attachedNote.length ? '<div class="agent-msg-attach">' + attachedNote.map(escapeHtml).join(" · ") + "</div>" : "")
      );

      // Пузырь ответа: контейнер под markdown + кнопка «Копировать» + мета.
      const aiMsg = addMsg("ai", "");
      const answerEl = document.createElement("div");
      answerEl.className = "agent-answer";
      answerEl.innerHTML = '<span class="agent-typing"><span class="typing-text">ИИ печатает</span><span class="typing-dots"><span></span><span></span><span></span></span></span>';
      const copyBtn = makeCopyBtn();
      const patchesEl = document.createElement("div");
      patchesEl.className = "agent-patches";
      patchesEl.hidden = true;
      const metaDiv = document.createElement("div");
      metaDiv.className = "agent-msg-meta";
      aiMsg.append(answerEl, copyBtn, patchesEl, metaDiv);

      // Эскалация "думает" -> "ещё думает" через 2 сек, если модель молчит.
      const slowTimer = setTimeout(() => {
        const typingText = aiMsg.querySelector(".typing-text");
        if (typingText) typingText.textContent = "Анализирую код (это может занять до 10 сек)";
      }, 2000);

      if (instructionEl) {
        instructionEl.value = "";
        instructionEl.style.height = "auto";
      }
      if (diffTextEl) diffTextEl.value = "";
      if (diffPanelEl) diffPanelEl.hidden = true;
      attachedFiles = [];
      attachedProjectId = "";
      attachedProjectName = "";
      if (typeof renderChips === "function") renderChips();
      if (priceBadgeEl) priceBadgeEl.textContent = "";
      // Также обнуляем бейдж, если он есть
      if (typeof window.attachedProjectId !== "undefined") window.attachedProjectId = "";

      let fullText = "";
      try {
        const res = await nbFetch("/api/agent/run/stream", {
          method: "POST",
          body: JSON.stringify(payload),
          signal: activeAbort.signal,
        });
        if (!res.ok || !res.body) {
          const err = await res.json().catch(() => ({}));
          if (res.status === 429 && err.code === "quota_exceeded") {
            aiMsg.innerHTML = escapeHtml(err.error) + '<br><a class="btn" href="' + (err.upgradeUrl || "/neobrain/plans") + '">Посмотреть тарифы</a>';
            aiMsg.appendChild(metaDiv);
            clearTimeout(slowTimer);
            runBtn.disabled = false;
            runBtn.classList.remove("loading");
            runBtn.hidden = false;
            stopBtn.hidden = true;
            return;
          }
          if (err.code === "MODEL_UNAVAILABLE") {
            aiMsg.innerHTML = "⚠️ " + escapeHtml(err.error) + "<br><i>Открываю настройки...</i>";
            aiMsg.appendChild(metaDiv);
            clearTimeout(slowTimer);
            runBtn.disabled = false;
            runBtn.classList.remove("loading");
            runBtn.hidden = false;
            stopBtn.hidden = true;
            // Автоматически открываем панель настроек
            const settingsBtn = document.getElementById("settingsBtn");
            if (settingsBtn) settingsBtn.click();
            return;
          }
          throw new Error(err.error || "HTTP " + res.status);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() || "";
          for (const part of parts) {
            const line = part.split("\n").find((l) => l.startsWith("data: "));
            if (!line) continue;
            const event = JSON.parse(line.slice(6));
            if (event.type === "delta") {
              clearTimeout(slowTimer);
              metaDiv.style.color = ""; // Сбрасываем цвет после инструмента
              metaDiv.textContent = ""; // Очищаем статус инструмента
              fullText += event.delta;
              answerEl.innerHTML = window.renderAgentAnswer(fullText);
              
              // Авто-обновление IDE после генерации.
              // Раньше вызывалось на КАЖДЫЙ delta стрима — дерево файлов и
              // iframe дёргались десятки раз за ответ, и IDE подвисала.
              // Теперь дебаунс: одно обновление через 700 мс после последнего
              // куска текста.
              if (window.loadProjectPreview && window.__ideActiveProjectId) {
                clearTimeout(window.__idePreviewRefreshT);
                window.__idePreviewRefreshT = setTimeout(function () {
                  if (window.loadProjectPreview && window.__ideActiveProjectId) {
                    window.loadProjectPreview(window.__ideActiveProjectId, true);
                  }
                }, 700);
              }
              if (window.Prism) Prism.highlightAllUnder(answerEl);
              enhanceCodeBlocks(answerEl);
              // Умный автоскролл: скроллим только если пользователь внизу
        const isAtBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 100;
        if (isAtBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
            } else if (event.type === "done") {
              // Безопасное обновление статус-бара
              const elModel = document.getElementById("statusModel");
              const elTokens = document.getElementById("statusTokens");
              const elCost = document.getElementById("statusCost");
              const elFill = document.getElementById("statusContextFill");
              
              if (elModel) elModel.textContent = event.model || "unknown";
              const totalT = (event.promptTokens || 0) + (event.outputTokens || 0);
              const pct = Math.min(100, Math.round((totalT / 64000) * 100));
              if (elTokens) elTokens.textContent = (totalT > 1000 ? (totalT/1000).toFixed(1)+'k' : totalT) + " / 64k";
              if (elFill) elFill.style.width = pct + "%";
              if (elCost) elCost.textContent = (event.costRub || 0).toFixed(2) + " ₽";
              window.dispatchEvent(new Event("refreshHistory"));
              metaDiv.textContent =
                event.model + " · " + event.promptTokens + "/" + event.outputTokens + " токенов · " +
                event.costRub + " ₽ " + (event.cached ? "(из кэша, 0 ₽)" : "");
              if (Array.isArray(event.changedFiles) && event.changedFiles.length) {
                const n = event.changedFiles.length;
                const word =
                  n % 10 === 1 && n % 100 !== 11 ? "файл"
                    : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "файла"
                      : "файлов";
                metaDiv.textContent += " · 📝 " + n + " " + word;
                // Фаза 2.3: показать diff последней задачи с «Принять/Отклонить».
                if (window.ideChangesShow) window.ideChangesShow();
              }
              if (fullText) {
                copyBtn.hidden = false;
                copyBtn.dataset.text = fullText;
                // Аналитика: «демо завершено» + «первая задача» агента — ключевая
                // точка воронки (по ТЗ: demo_complete, first_task). Срабатывает один
                // раз на браузер (флаг в localStorage).
                try {
                  if (!localStorage.getItem("nb_agent_first_task_sent")) {
                    localStorage.setItem("nb_agent_first_task_sent", "1");
                    safeYmGoal("first_task");
                    tmrGoal("first_task");
                    safeYmGoal("demo_complete");
                    tmrGoal("demo_complete");
                  }
                } catch (e) { /* localStorage недоступен — цель пропускаем, не критично */ }
              }
            } else if (event.type === "tool_call") {
              clearTimeout(slowTimer);
              const toolName = event.tool;
              const fileName = event.args?.path ? event.args.path.split('/').pop() : '';
              let actionText = "⏳ Выполняю действие агента...";
              if (toolName === "read_file") actionText = "🔍 Читаю файл " + fileName + "...";
              else if (toolName === "write_file") actionText = "✍️ Записываю изменения в " + fileName + "...";
              else if (toolName === "list_files") actionText = "📂 Смотрю файлы проекта...";
              else if (toolName === "search_files") actionText = "🔍 Ищу \"" + (event.args?.query || "") + "\" в проекте...";
              else if (toolName === "edit_file") actionText = "✏️ Редактирую файл " + fileName + "...";
              else if (toolName === "create_plan") actionText = "📋 Составляю план действий...";
              else if (toolName === "test_site") actionText = "🧪 Тестирую страницу в виртуальном браузере...";
              else if (toolName === "web_search") actionText = "🌐 Ищу в интернете: " + (event.args?.query || "") + "...";
              else if (toolName === "fetch_url") actionText = "🌐 Читаю страницу...";
              else if (toolName === "project_status") actionText = "📦 Проверяю статус проекта...";
              else if (toolName === "deploy_site") actionText = "🚀 Собираю и деплою сайт...";
              else if (toolName === "publish_site") actionText = "🌍 Публикую сайт...";
              else if (toolName === "reviewer") actionText = "🔍 Ревьюер проверяет код" + (fileName ? " " + fileName : "") + "...";
              
              metaDiv.textContent = actionText;
              metaDiv.style.color = "#7fe1f4";
              const _isAtBottomTool = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 100;
              if (_isAtBottomTool) messagesEl.scrollTop = messagesEl.scrollHeight;
            } else if (event.type === "patch") {
              // П.1.4: файл изменён — показываем строку под ответом и
              // обновляем дерево/превью IDE, не дожидаясь конца ответа.
              renderPatch(patchesEl, event);
              if (window.loadProjectPreview && window.__ideActiveProjectId) {
                clearTimeout(window.__idePreviewRefreshT);
                window.__idePreviewRefreshT = setTimeout(function () {
                  if (window.loadProjectPreview && window.__ideActiveProjectId) {
                    window.loadProjectPreview(window.__ideActiveProjectId, true);
                  }
                }, 400);
              }
            } else if (event.type === "subagent_review") {
              // Phase 4.4: второй агент (Reviewer) нашёл замечания — показываем
              // блоком под ответом ассистента. Не блокирует основной поток.
              renderSubagentReview(aiMsg, event);
            } else if (event.type === "error") {
              throw new Error(event.error);
            }
          }
        }
      } catch (err) {
        if (err.name === "AbortError") {
          metaDiv.textContent = "Остановлено пользователем" + (fullText ? "" : " — ответ не сформирован");
          if (!fullText) aiMsg.innerHTML = "⏹️ Остановлено";
        } else {
          aiMsg.innerHTML = "⚠️ " + escapeHtml(err.message || String(err));
        }
        aiMsg.appendChild(metaDiv);
      } finally {
        // Всегда обновляем историю, даже если ответ упал или завис
        window.dispatchEvent(new Event("refreshHistory"));
      }
      clearTimeout(slowTimer);

      // Запомнить диалог (только при включённой памяти и удачном ответе).
      if (chatPrefs.dialogue && fullText) {
        dialogHistory.push({ role: "user", content: payload.instruction });
        dialogHistory.push({ role: "assistant", content: fullText });
        dialogHistory = dialogHistory.slice(-HISTORY_MAX);
        saveHistory();
      }

      runBtn.disabled = false;
            runBtn.classList.remove("loading");
      runBtn.hidden = false;
      stopBtn.hidden = true;
      activeAbort = null;
    });

    // --- Настройки чата (шестерёнка). ---
    const settingsPanel = document.getElementById("settingsModal");
    const settingsBtn = document.getElementById("settingsBtn");
    if (settingsBtn) {
      settingsBtn.addEventListener("click", () => {
        const modal = document.getElementById("settingsModal");
        if (modal) {
          modal.hidden = !modal.hidden;
          if (!modal.hidden) populateSettings();
        }
      });
    }

    function populateSettings() {
      const modelSel = document.getElementById("setModel");
      const toneSel = document.getElementById("setTone");
      const tempRange = document.getElementById("setTemp");
      const tempVal = document.getElementById("setTempVal");
      const dialogueChk = document.getElementById("setDialogue");
      const modelNote = document.getElementById("setModelNote");

      const models = (CS.availableModels && CS.availableModels.length)
        ? CS.availableModels
        : [{ id: "deepseek-chat", label: "DeepSeek Chat" }];
      modelSel.innerHTML = models.map((m) => {
        const isDisabled = m.available === false;
        const suffix = isDisabled ? " (недоступна)" : "";
        return '<option value="' + m.id + '"' + (isDisabled ? ' disabled' : '') + '>' + escapeHtml(m.label + suffix) + "</option>";
      }).join("");
      modelSel.value = chatPrefs.model;
      // Гости и бесплатный тариф — модель фиксируется сервером (FREE_TIER_MODEL).
      modelSel.disabled = !CS.paid;
      if (modelNote) modelNote.hidden = CS.paid;

      toneSel.value = chatPrefs.tone;
      tempRange.value = String(chatPrefs.temperature);
      tempVal.textContent = Number(chatPrefs.temperature).toFixed(1);
      dialogueChk.checked = chatPrefs.dialogue;
    }

    document.getElementById("setTemp").addEventListener("input", (e) => {
      document.getElementById("setTempVal").textContent = Number(e.target.value).toFixed(1);
    });

    document.getElementById("saveSettingsBtn").addEventListener("click", async () => {
      const next = {
        model: document.getElementById("setModel").value,
        tone: document.getElementById("setTone").value,
        temperature: parseFloat(document.getElementById("setTemp").value),
        dialogue: document.getElementById("setDialogue").checked,
      };
      chatPrefs = next;
      const note = document.getElementById("settingsNote");
      if (CS.loggedIn) {
        try {
          const res = await nbFetch("/api/agent/settings", {
            method: "PUT",
            body: JSON.stringify({ settings: next }),
          });
          if (res.ok) {
            const d = await res.json();
            if (d && d.settings) chatPrefs = { ...defaultPrefs(), ...d.settings };
            note.textContent = "✓ Сохранено";
          } else {
            note.textContent = "Не сохранилось — попробуйте ещё раз";
          }
        } catch {
          note.textContent = "Сеть недоступна";
        }
      } else {
        savePrefsLocal();
        note.textContent = "✓ Сохранено (на этом устройстве)";
      }
      setTimeout(() => { note.textContent = ""; }, 2500);
    });

    // --- Новый диалог: очистить историю и начать заново. ---
    const _clearChatBtn = document.getElementById("clearChatBtn");
    if (_clearChatBtn) _clearChatBtn.addEventListener("click", async () => {
  // Спрашиваем, сохранять ли контекст
  const hasHistory = dialogHistory && dialogHistory.length > 0;
  let saveContext = false;
  
  if (hasHistory) {
    saveContext = confirm("Сохранить контекст диалога в память проекта?\n\n(Агент запомнит важные факты и не будет переспрашивать)");
  }

  if (saveContext && dialogHistory.length > 0) {
    try {
      const res = await nbFetch("/api/agent/compress", {
        method: "POST",
        body: JSON.stringify({ history: dialogHistory, projectId: CS.currentProjectId || null }),
      });
      if (res.ok) {
        const d = await res.json();
        showToast("Контекст сохранён. Резюме: " + (d.summary || "готово"), "success");
      } else {
        showToast("Не удалось сохранить контекст", "error");
      }
    } catch (e) {
      showToast("Ошибка: " + e.message, "error");
    }
  }

  // Очищаем (старый код ниже)
  if (dialogHistory.length) {
      dialogHistory = [];
      saveHistory();
      attachedFiles = [];
      attachedProjectId = "";
      attachedProjectName = "";
      diffTextEl.value = "";
      diffPanelEl.hidden = true;
      renderChips();
      messagesEl.innerHTML = WELCOME_HTML;
      if (priceBadgeEl) priceBadgeEl.textContent = "";
      instructionEl.focus();
    }
  });

    // Стартовое состояние: история диалога или приветствие + подхват
    // «?task=<id>» из кабинета (повторить задачу). Раньше initChat() не вызывался
    // нигде — чат открывался с пустым #agentMessages.
    bindQuickPrompts();
  initChat();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();

    // Drag & Drop для файлов
    const chatContainer = document.querySelector('.agent-chat');
    const dropzone = document.getElementById('agentDropzone');
    if (chatContainer && dropzone) {
      let dragCounter = 0;
      dropzone.removeAttribute('hidden'); // Убираем атрибут, теперь управляем через CSS
      chatContainer.addEventListener('dragenter', (e) => {
        e.preventDefault();
        dragCounter++;
        dropzone.classList.add('is-dragging');
      });
      chatContainer.addEventListener('dragleave', (e) => {
        dragCounter--;
        if (dragCounter <= 0) {
          dragCounter = 0;
          dropzone.classList.remove('is-dragging');
        }
      });
      chatContainer.addEventListener('dragover', (e) => e.preventDefault());
      chatContainer.addEventListener('drop', (e) => {
        e.preventDefault();
        dragCounter = 0;
        dropzone.classList.remove('is-dragging');
        
        const file = e.dataTransfer.files[0];
        if (!file) return;
        
        const reader = new FileReader();
        reader.onload = (ev) => {
          // Существующая функция добавления вложения (см. attachFile)
          if (typeof attachedFiles !== 'undefined' && typeof renderChips === 'function') {
            attachedFiles.push({ name: file.name, content: ev.target.result });
            renderChips();
          }
        };
        reader.readAsText(file);
      });
    }


// =========================================
// Quick Actions (Быстрые действия)
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  const chips = document.querySelectorAll(".agent-chip");
  const instructionEl = document.getElementById("instruction");

  if (chips.length && instructionEl) {
    chips.forEach(chip => {
      chip.addEventListener("click", () => {
        const prompt = chip.getAttribute("data-prompt");
        if (prompt) {
          instructionEl.value = prompt;
          instructionEl.focus();
          // Триггерим событие input, чтобы поле могло изменить высоту (если нужно)
          instructionEl.dispatchEvent(new Event('input'));
        }
      });
    });
  }
});

// =========================================
// AUTO-RESIZE TEXTAREA (Как в ChatGPT)
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  const instructionEl = document.getElementById("instruction");
  if (instructionEl) {
    instructionEl.addEventListener("input", function() {
      this.style.height = "auto";
      this.style.height = (this.scrollHeight) + "px";
    });
    // Сброс высоты после отправки
    const form = document.getElementById("agentForm");
    if (form) {
      form.addEventListener("submit", () => {
        setTimeout(() => {
          instructionEl.style.height = "auto";
        }, 100);
      });
    }
  }
});

// =========================================
// SCROLL TO BOTTOM LOGIC
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  const messagesContainer = document.getElementById("agentMessages");
  const scrollBtn = document.getElementById("scrollBottomBtn");
  
  if (messagesContainer && scrollBtn) {
    messagesContainer.addEventListener("scroll", () => {
      // Если прокрутили вверх больше чем на 200px
      if (messagesContainer.scrollTop < messagesContainer.scrollHeight - messagesContainer.clientHeight - 200) {
        scrollBtn.classList.add("show");
      } else {
        scrollBtn.classList.remove("show");
      }
    });

    scrollBtn.addEventListener("click", () => {
      messagesContainer.scrollTo({
        top: messagesContainer.scrollHeight,
        behavior: "smooth"
      });
    });
  }
});

// =========================================
// CODE BLOCK ENHANCER (Улучшитель кода)
// =========================================
function enhanceCodeBlocks() {
  // Ищем все блоки кода в сообщениях ИИ, которые еще не обернуты
  document.querySelectorAll('.agent-msg-ai pre').forEach(pre => {
    if (pre.parentElement.classList.contains('code-block-wrapper')) return;

    const code = pre.querySelector('code');
    if (!code) return;

    // Создаем обертку
    const wrapper = document.createElement('div');
    wrapper.className = 'code-block-wrapper';
    
    // Создаем шапку (определяем язык)
    const header = document.createElement('div');
    header.className = 'code-block-header';
    
    // Пытаемся угадать язык по классам (например, language-js)
    const langClass = Array.from(code.classList).find(c => c.startsWith('language-'));
    const lang = langClass ? langClass.replace('language-', '').toUpperCase() : 'КОД';

    header.innerHTML = `<span>${lang}</span><button class="copy-code-btn">Копировать</button>`;
    
    // Вставляем обертку перед pre
    pre.parentNode.insertBefore(wrapper, pre);
    wrapper.appendChild(header);
    wrapper.appendChild(pre);

    // Добавляем логику копирования
    const copyBtn = header.querySelector('.copy-code-btn');
    copyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(code.innerText).then(() => {
        copyBtn.textContent = 'Скопировано!';
        if (window.showToast) showToast('Код скопирован в буфер обмена', 'success');
        setTimeout(() => { copyBtn.textContent = 'Копировать'; }, 2000);
      }).catch(err => {
        if (window.showToast) showToast('Ошибка копирования', 'error');
      });
    });
  });
}

// Наблюдатель за изменениями в чате
document.addEventListener("DOMContentLoaded", () => {
  const messagesEl = document.getElementById("agentMessages");
  if (messagesEl) {
    // Запускаем один раз при загрузке (для истории)
    enhanceCodeBlocks();

    // Следим за новыми сообщениями
    const observer = new MutationObserver((mutations) => {
      let shouldEnhance = false;
      mutations.forEach((mutation) => {
        if (mutation.addedNodes.length > 0) shouldEnhance = true;
      });
      if (shouldEnhance) {
        // Небольшая задержка, чтобы Markdown успел отрендериться
        setTimeout(enhanceCodeBlocks, 100);
      }
    });

    observer.observe(messagesEl, { childList: true, subtree: true });
  }
});

// =========================================
// SMOOTH MESSAGE APPEARANCE
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  const messagesEl = document.getElementById("agentMessages");
  if (!messagesEl) return;

  // Наблюдаем за добавлением новых сообщений
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType === 1 && node.classList && node.classList.contains("agent-msg")) {
          // Добавляем класс для анимации
          node.style.animation = "none";
          node.offsetHeight; // Форсируем reflow
          node.style.animation = "messageSlideIn 0.3s ease-out forwards";
        }
      });
    });
  });

  observer.observe(messagesEl, { childList: true });
});

// =========================================
// SMART SEND BUTTON PULSE
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  const instructionEl = document.getElementById("instruction");
  const formEl = document.getElementById("agentForm");
  
  if (instructionEl && formEl) {
    instructionEl.addEventListener("input", () => {
      if (instructionEl.value.trim().length > 0) {
        formEl.classList.add("has-text");
      } else {
        formEl.classList.remove("has-text");
      }
    });
    
    // Сброс при отправке
    formEl.addEventListener("submit", () => {
      formEl.classList.remove("has-text");
    });
  }
});

// =========================================
// TEMPLATE GALLERY CLICKS
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  const templateCards = document.querySelectorAll(".template-card");
  const instructionEl = document.getElementById("instruction");
  
  if (templateCards.length && instructionEl) {
    templateCards.forEach(card => {
      card.addEventListener("click", () => {
        const prompt = card.getAttribute("data-prompt");
        if (prompt) {
          instructionEl.value = prompt;
          instructionEl.focus();
          instructionEl.dispatchEvent(new Event('input')); // Триггерим авто-растягивание
        }
      });
    });
  }
});
