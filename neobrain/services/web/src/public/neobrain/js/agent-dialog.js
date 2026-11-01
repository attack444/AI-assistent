// Экран новой задачи: собирает промпт и открывает существующий чат/IDE.
(function () {
  "use strict";
  function init() {
    const prompt = document.getElementById("agentPrompt");
    const project = document.getElementById("agentProject");
    const start = document.getElementById("agentStart");
    const msg = document.getElementById("agentMsg");

    document.querySelectorAll("[data-prompt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (prompt) {
          prompt.value = btn.dataset.prompt || "";
          prompt.focus();
        }
      });
    });

    start?.addEventListener("click", () => {
      const text = prompt ? prompt.value.trim() : "";
      if (!text) {
        if (msg) msg.textContent = "Опишите задачу — хотя бы одно предложение.";
        prompt?.focus();
        return;
      }
      const qp = new URLSearchParams();
      qp.set("prompt", text);
      if (project && project.value) qp.set("project", project.value);
      window.location.href = "/neobrain/chat?" + qp.toString();
    });

    prompt?.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") start?.click();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
