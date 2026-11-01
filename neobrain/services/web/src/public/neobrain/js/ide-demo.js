// NeoBrain IDE: демо-редактор. Только переключение файлов/терминала и предпросмотр.
(function () {
  "use strict";

  function init() {
    const files = Array.from(document.querySelectorAll("[data-ide-file]"));
    const tabs = Array.from(document.querySelectorAll("[data-ide-tab]"));
    const appCode = document.getElementById("ideCodeApp");
    const stylesCode = document.getElementById("ideCodeStyles");
    const breadcrumb = document.getElementById("ideBreadcrumb");

    function selectFile(name) {
      const isStyles = name === "styles.css";
      if (appCode) appCode.hidden = isStyles;
      if (stylesCode) stylesCode.hidden = !isStyles;
      files.forEach((f) => f.classList.toggle("is-active", f.dataset.ideFile === name));
      tabs.forEach((t) => t.classList.toggle("is-active", t.dataset.ideTab === name));
      if (breadcrumb) breadcrumb.textContent = isStyles ? "src / styles.css" : "src / App.tsx / App";
    }

    files.forEach((f) => {
      f.addEventListener("click", () => {
        if (f.dataset.ideFile === "App.tsx" || f.dataset.ideFile === "styles.css") selectFile(f.dataset.ideFile);
      });
    });
    tabs.forEach((t) => t.addEventListener("click", () => selectFile(t.dataset.ideTab)));

    const termTabs = Array.from(document.querySelectorAll("[data-ide-term]"));
    const termPanels = { terminal: document.getElementById("ideTerminalPanel"), output: document.getElementById("ideOutputPanel"), problems: document.getElementById("ideProblemsPanel") };
    termTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        termTabs.forEach((t) => t.classList.toggle("is-active", t === tab));
        Object.entries(termPanels).forEach(([key, panel]) => { if (panel) panel.hidden = key !== tab.dataset.ideTerm; });
      });
    });

    const modal = document.getElementById("idePreviewModal");
    function openPreview() { if (modal) modal.hidden = false; }
    document.getElementById("ideRunDemo")?.addEventListener("click", openPreview);
    document.getElementById("idePreviewTop")?.addEventListener("click", openPreview);
    document.getElementById("idePreviewClose")?.addEventListener("click", () => { if (modal) modal.hidden = true; });
    modal?.addEventListener("click", (e) => { if (e.target === modal) modal.hidden = true; });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modal && !modal.hidden) modal.hidden = true; });

    const assistant = document.getElementById("ideAssistantInput");
    document.querySelectorAll("[data-ide-prompt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (assistant) { assistant.value = btn.dataset.idePrompt || ""; assistant.focus(); }
      });
    });
    document.getElementById("ideAssistantSend")?.addEventListener("click", () => {
      const text = assistant ? assistant.value.trim() : "";
      if (!text) { assistant?.focus(); return; }
      window.location.href = "/neobrain/chat?prompt=" + encodeURIComponent(text);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
