// Плавающий виджет техподдержки (справа снизу, на всех страницах).
// Диалог хранится на сервере (/api/support/chat/history), ответ приходит
// потоком SSE (/api/support/chat/stream) — без Cloudflare/React.
(function () {
  // В IDE виджет не нужен: он открывался поверх превью вторым чатом и мешал
  // работе с агентом (2026-10-31). Раньше здесь был просто return — кнопка
  // оставалась в разметке и висела поверх превью. Теперь убираем её из DOM.
  if (document.querySelector(".ide-layout")) {
    document.getElementById("supportToggle")?.remove();
    document.getElementById("supportPanel")?.remove();
    return;
  }
  const toggle = document.getElementById("supportToggle");
  const panel = document.getElementById("supportPanel");
  const closeBtn = document.getElementById("supportClose");
  const messages = document.getElementById("supportMessages");
  const typing = document.getElementById("supportTyping");
  const form = document.getElementById("supportForm");
  const input = document.getElementById("supportInput");
  if (!toggle || !panel || !messages || !form || !input) return;

  let historyLoaded = false;
  let streaming = false;

  function scroll() {
    messages.scrollTop = messages.scrollHeight;
  }

  function addMessage(text, who) {
    const div = document.createElement("div");
    div.className = `support-msg support-msg-${who}`;
    div.textContent = text || "";
    messages.appendChild(div);
    scroll();
    return div;
  }

  function clearGreeting() {
    const greeting = messages.querySelector(".support-msg-ai");
    if (greeting) greeting.remove();
  }

  async function loadHistory() {
    if (historyLoaded) return;
    historyLoaded = true;
    try {
      const res = await nbFetch("/api/support/chat/history", { method: "GET" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data.messages) || !data.messages.length) return;
      clearGreeting();
      data.messages.forEach((m) => {
        if (m.role === "user") addMessage(m.content, "user");
        else if (m.role === "operator") addMessage("Оператор: " + m.content, "ai");
        else if (m.role === "assistant") addMessage(m.content, "ai");
      });
    } catch { /* чат продолжит работать без истории */ }
  }

  function parseBlock(block) {
    const lines = block.split("\n");
    let event = "message";
    const dataLines = [];
    for (const line of lines) {
      if (line.startsWith("event: ")) event = line.slice(7).trim();
      else if (line.startsWith("data: ")) dataLines.push(line.slice(6));
    }
    if (!dataLines.length) return null;
    try { return { event, data: JSON.parse(dataLines.join("\n")) }; } catch { return null; }
  }

  async function streamAnswer(text, bubble) {
    const res = await nbFetch("/api/support/chat/stream", {
      method: "POST",
      body: JSON.stringify({ message: text }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || "Не получилось отправить сообщение");
    }
    if (!res.body || !res.body.getReader) {
      const data = await res.json().catch(() => ({}));
      bubble.textContent = data.response || "Не получилось получить ответ";
      return { status: data.status || "resolved" };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let done = null;
    while (true) {
      const { done: ended, value } = await reader.read();
      if (ended) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() || "";
      for (const part of parts) {
        const parsed = parseBlock(part);
        if (!parsed) continue;
        if (parsed.event === "delta" && parsed.data.text) {
          bubble.textContent += parsed.data.text;
          scroll();
        } else if (parsed.event === "done") {
          done = parsed.data;
        }
      }
    }
    return done || { status: "resolved" };
  }

  toggle.addEventListener("click", () => {
    const hidden = panel.hasAttribute("hidden");
    if (hidden) {
      panel.removeAttribute("hidden");
      loadHistory();
      input.focus();
    } else {
      panel.setAttribute("hidden", "");
    }
  });
  closeBtn?.addEventListener("click", () => panel.setAttribute("hidden", ""));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (streaming) return;
    const text = input.value.trim();
    if (!text) return;
    addMessage(text, "user");
    input.value = "";
    input.disabled = true;
    streaming = true;
    typing?.setAttribute("hidden", "");
    const bubble = addMessage("", "ai");

    try {
      const done = await streamAnswer(text, bubble);
      if (done.status === "pending_admin") {
        addMessage("Это важный вопрос — я передал его оператору, он ответит лично.", "ai");
      }
    } catch (err) {
      bubble.textContent = err.message || "Сеть недоступна, попробуйте позже.";
      bubble.classList.add("support-msg-error");
    } finally {
      streaming = false;
      input.disabled = false;
      input.focus();
      scroll();
    }
  });
})();
