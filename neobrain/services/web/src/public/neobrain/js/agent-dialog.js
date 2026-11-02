// Экран новой задачи: создаёт AgentTask с model/mode/project_context и
// передаёт её в новый IDE, где она выполняется.
(function () {
  "use strict";
  function init() {
    const prompt = document.getElementById("agentPrompt");
    const project = document.getElementById("agentProject");
    const mode = document.getElementById("agentMode");
    const model = document.getElementById("agentModel");
    const role = document.getElementById("agentSelect");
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

    start?.addEventListener("click", async () => {
      const text = prompt ? prompt.value.trim() : "";
      if (!text) {
        if (msg) msg.textContent = "Опишите задачу — хотя бы одно предложение.";
        prompt?.focus();
        return;
      }
      const uiMode = mode ? mode.value : "plan_and_build";
      const backendMode = uiMode === "plan" ? "plan" : "build";
      if (start) { start.disabled = true; start.textContent = "Создаю задачу…"; }
      if (msg) msg.textContent = "";
      try {
        const body = { instruction: text, mode: backendMode };
        if (role && role.value) body.agent_role = role.value;
        if (model && model.value) body.model = model.value;
        if (project && project.value) body.project_context = project.value;
        const res = await nbFetch("/api/agent/tasks", { method: "POST", body: JSON.stringify(body) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Не удалось создать задачу");
        const qp = new URLSearchParams();
        qp.set("task", d.task.id);
        if (project && project.value) qp.set("project", project.value);
        window.location.href = "/neobrain/ide?" + qp.toString();
      } catch (e) {
        if (msg) msg.textContent = e.message || String(e);
        if (start) { start.disabled = false; start.textContent = "Начать задачу →"; }
      }
    });

    prompt?.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") start?.click();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
