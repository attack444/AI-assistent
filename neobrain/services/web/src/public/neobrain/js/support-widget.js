// Плавающий виджет техподдержки (справа снизу, на всех страницах).
// Открывает диалог, шлёт вопрос на /api/support/ask, показывает индикатор
// "ИИ отвечает…" пока ждём ответ, выводит переписку в стиле мессенджера.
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
  if (!toggle || !panel) return;

  function addMessage(text, who) {
    const div = document.createElement("div");
    div.className = `support-msg support-msg-${who}`;
    div.textContent = text;
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
  }

  toggle.addEventListener("click", () => {
    const hidden = panel.hasAttribute("hidden");
    if (hidden) {
      panel.removeAttribute("hidden");
      input.focus();
    } else {
      panel.setAttribute("hidden", "");
    }
  });
  closeBtn?.addEventListener("click", () => panel.setAttribute("hidden", ""));

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    addMessage(text, "user");
    input.value = "";
    input.disabled = true;
    typing.removeAttribute("hidden");
    messages.scrollTop = messages.scrollHeight;

    try {
      const res = await nbFetch("/api/support/ask", {
        method: "POST",
        body: JSON.stringify({ message: text }),
      });
      const data = await res.json().catch(() => ({}));
      typing.setAttribute("hidden", "");
      if (!res.ok) {
        addMessage(data.error || "Не получилось отправить сообщение, попробуйте позже.", "ai");
      } else {
        addMessage(data.response, "ai");
        if (data.status === "pending_admin") {
          addMessage("Это похоже на важный вопрос — я передал его администратору, он ответит лично.", "ai");
        }
      }
    } catch {
      typing.setAttribute("hidden", "");
      addMessage("Сеть недоступна, попробуйте позже.", "ai");
    } finally {
      input.disabled = false;
      input.focus();
    }
  });
})();
