// =============================================================================
//  ИИ-агент: чат-лента (как в Cursor) + вложения (файлы/свой проект) + diff-вид
//  ответа. Каждое сообщение — независимый запуск агента (без памяти между
//  сообщениями на сервере), но визуально выглядит как обычный чат.
// =============================================================================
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

let attachedFiles = []; // [{ name, content }]
let attachedProjectId = "";
let attachedProjectName = "";
let projectsLoaded = false;

function addMsg(role, html) {
  const div = document.createElement("div");
  div.className = `agent-msg agent-msg-${role}`;
  div.innerHTML = html;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return div;
}

function renderChips() {
  const chips = [
    ...attachedFiles.map((f, i) => ({ label: `📄 ${f.name}`, onRemove: () => attachedFiles.splice(i, 1) && renderChips() })),
    ...(attachedProjectId ? [{ label: `📁 ${attachedProjectName}`, onRemove: () => { attachedProjectId = ""; attachedProjectName = ""; renderChips(); } }] : []),
  ];
  chipsEl.hidden = chips.length === 0;
  chipsEl.innerHTML = "";
  chips.forEach((c) => {
    const chip = document.createElement("span");
    chip.className = "agent-chip";
    chip.innerHTML = `${escapeHtml(c.label)} <button type="button" aria-label="Убрать">✕</button>`;
    chip.querySelector("button").addEventListener("click", () => {
      c.onRemove();
    });
    chipsEl.appendChild(chip);
  });
}

// --- Автоувеличение textarea инструкции, как в обычных чатах. ---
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

// --- Кнопка "⎇" — показать/скрыть поле для ручного git diff. ---
document.getElementById("diffToggleBtn").addEventListener("click", () => {
  diffPanelEl.hidden = !diffPanelEl.hidden;
  if (!diffPanelEl.hidden) diffTextEl.focus();
});

// --- Кнопка "📎" — открыть меню вложений. ---
document.getElementById("attachBtn").addEventListener("click", () => {
  attachMenuEl.hidden = !attachMenuEl.hidden;
});

document.getElementById("attachFileTrigger").addEventListener("click", () => fileInputEl.click());

fileInputEl.addEventListener("change", async () => {
  const files = Array.from(fileInputEl.files || []).slice(0, 5 - attachedFiles.length);
  for (const file of files) {
    if (file.size > 50 * 1024) {
      addMsg("ai", `⚠️ Файл «${escapeHtml(file.name)}» больше 50 КБ — пропускаю (лимит на вложение).`);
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
      projects.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join("");
  } catch {
    projectSelectEl.innerHTML = '<option value="">Не вошли в аккаунт — доступно после регистрации</option>';
  }
});

projectSelectEl.addEventListener("change", () => {
  const opt = projectSelectEl.selectedOptions[0];
  if (!opt || !opt.value) return;
  attachedProjectId = opt.value;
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

document.getElementById("quoteBtn").addEventListener("click", async () => {
  if (!instructionEl.value.trim()) { instructionEl.focus(); return; }
  const res = await nbFetch("/api/agent/quote", { method: "POST", body: JSON.stringify(currentPayload()) });
  const q = await res.json();
  priceBadgeEl.textContent = `≈ ${q.costRub} ₽ · модель ${q.model} · ~${q.promptTokens} вход. токенов`;
});

let activeAbort = null;

document.getElementById("stopBtn").addEventListener("click", () => {
  activeAbort?.abort();
});

document.getElementById("agentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = currentPayload();
  if (!payload.instruction) { instructionEl.focus(); return; }

  const runBtn = document.getElementById("runBtn");
  const stopBtn = document.getElementById("stopBtn");
  runBtn.disabled = true;
  runBtn.hidden = true;
  stopBtn.hidden = false;
  activeAbort = new AbortController();

  // Пузырь пользователя — сразу видно, что отправили (включая вложения).
  const attachedNote = [
    ...attachedFiles.map((f) => `📄 ${f.name}`),
    ...(attachedProjectId ? [`📁 ${attachedProjectName}`] : []),
  ];
  addMsg(
    "user",
    escapeHtml(payload.instruction) +
      (attachedNote.length ? `<div class="agent-msg-attach">${attachedNote.map(escapeHtml).join(" · ")}</div>` : "")
  );

  // Пузырь ответа — заполняется по мере стрима. Эскалация текста "думает" ->
  // "ещё думает" через 2 сек, если модель не начала отвечать (см. рекомендации
  // по UX стриминга: не оставлять пользователя смотреть на пустой спиннер).
  const aiMsg = addMsg("ai", '<span class="agent-typing">Печатает<span class="agent-caret">▍</span></span>');
  const metaDiv = document.createElement("div");
  metaDiv.className = "agent-msg-meta";
  aiMsg.appendChild(metaDiv);
  const slowTimer = setTimeout(() => {
    const typing = aiMsg.querySelector(".agent-typing");
    if (typing) typing.firstChild.textContent = "Ещё думаю, иногда занимает до 10 сек";
  }, 2000);

  instructionEl.value = "";
  instructionEl.style.height = "auto";
  diffTextEl.value = "";
  diffPanelEl.hidden = true;
  attachedFiles = [];
  attachedProjectId = "";
  attachedProjectName = "";
  renderChips();
  priceBadgeEl.textContent = "";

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
        aiMsg.innerHTML = `${escapeHtml(err.error)}<br><a class="btn" href="${err.upgradeUrl || "/neobrain/plans"}">Посмотреть тарифы</a>`;
        aiMsg.appendChild(metaDiv);
        clearTimeout(slowTimer);
        runBtn.disabled = false;
        runBtn.hidden = false;
        stopBtn.hidden = true;
        return;
      }
      throw new Error(err.error || `HTTP ${res.status}`);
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
          fullText += event.delta;
          aiMsg.innerHTML = window.renderAgentAnswer(fullText);
          aiMsg.appendChild(metaDiv);
          messagesEl.scrollTop = messagesEl.scrollHeight;
        } else if (event.type === "done") {
          metaDiv.textContent =
            `${event.model} · ${event.promptTokens}/${event.outputTokens} токенов · ` +
            `${event.costRub} ₽ ${event.cached ? "(из кэша, 0 ₽)" : ""}`;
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
      aiMsg.innerHTML = `⚠️ ${escapeHtml(err.message || String(err))}`;
    }
    aiMsg.appendChild(metaDiv);
  }
  clearTimeout(slowTimer);
  runBtn.disabled = false;
  runBtn.hidden = false;
  stopBtn.hidden = true;
  activeAbort = null;
});
