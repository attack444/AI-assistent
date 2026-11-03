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
    const roleTitle = document.getElementById("agentRoleTitle");
    const modelInfo = document.getElementById("agentModelInfo");
    const start = document.getElementById("agentStart");
    const msg = document.getElementById("agentMsg");
    const estimate = document.getElementById("agentEstimate");
    let estimateSeq = 0;

    function syncModelInfo() {
      if (!model || !modelInfo) return;
      const opt = model.selectedOptions[0];
      if (!opt) { modelInfo.textContent = ""; return; }
      const parts = [];
      const ctx = Number(opt.dataset.context || 0);
      if (ctx > 0) parts.push(`контекст ${Math.round(ctx / 1024)}K`);
      const pin = Number(opt.dataset.priceIn || 0);
      const pout = Number(opt.dataset.priceOut || 0);
      if (pin > 0 || pout > 0) {
        parts.push(`вход ${pin.toFixed(2)} ₽/1M · выход ${pout.toFixed(2)} ₽/1M`);
      }
      if (opt.dataset.tools === "0") parts.push("без tools");
      const tags = String(opt.dataset.tags || "").trim();
      if (tags) parts.push(tags);
      const desc = String(opt.dataset.desc || "").trim();
      modelInfo.textContent = parts.join(" · ") + (desc ? ` — ${desc}` : "");
    }
    model?.addEventListener("change", syncModelInfo);
    syncModelInfo();

    function syncRoleTitle() {
      if (!role || !roleTitle) return;
      const label = role.selectedOptions[0] ? role.selectedOptions[0].textContent.trim() : "";
      if (label) roleTitle.textContent = label;
    }
    role?.addEventListener("change", syncRoleTitle);
    syncRoleTitle();

    async function refreshEstimate() {
      if (!estimate) return;
      const seq = ++estimateSeq;
      const body = {
        instruction: prompt ? prompt.value.trim().slice(0, 4000) : "",
        mode: mode ? mode.value : "build",
      };
      if (model && model.value) body.model = model.value;
      if (project && project.value) body.projectId = project.value;
      try {
        const res = await nbFetch("/api/agent/quote", { method: "POST", body: JSON.stringify(body) });
        const d = await res.json().catch(() => ({}));
        if (seq !== estimateSeq) return;
        if (!res.ok || typeof d.costRub !== "number") throw new Error(d.error || "quote failed");
        const modelLabel = model && model.selectedOptions[0]
          ? model.selectedOptions[0].textContent.trim()
          : (d.model || "модель");
        const modeLabel = body.mode === "plan" ? "Только план" : "План и реализация";
        const max = Number(d.maxCostRub);
        const reserve = Number.isFinite(max) && max > Number(d.costRub)
          ? ` · резерв до ${max.toFixed(2)} ₽`
          : "";
        estimate.textContent = `≈ ${Number(d.costRub).toFixed(2)} ₽${reserve} · ${modelLabel} · ${modeLabel}`;
      } catch {
        if (seq === estimateSeq) estimate.textContent = "Не удалось рассчитать стоимость — она будет видна при запуске.";
      }
    }

    model?.addEventListener("change", refreshEstimate);
    mode?.addEventListener("change", refreshEstimate);
    project?.addEventListener("change", refreshEstimate);
    let estimateTimer = null;
    prompt?.addEventListener("input", () => {
      clearTimeout(estimateTimer);
      estimateTimer = setTimeout(refreshEstimate, 450);
    });
    refreshEstimate();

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
        if (window.crypto && crypto.randomUUID) body.clientRequestId = crypto.randomUUID();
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
