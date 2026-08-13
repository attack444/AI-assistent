// =============================================================================
//  Рендер ответа ИИ-агента в стиле diff-вида (как в Cursor/GitHub): системный
//  промпт агента (см. agentController.js) всегда просит отвечать патчем, так
//  что просто раскрашиваем построчно по префиксу — без гадания "это diff или
//  не diff", поэтому нет "мигания" при потоковой печати ответа.
// =============================================================================
(function () {
  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[ch]));
  }

  function lineClass(line) {
    if (/^diff --git/.test(line)) return "diff-line diff-file";
    if (/^(---|\+\+\+)\s/.test(line)) return "diff-line diff-file";
    if (/^@@/.test(line)) return "diff-line diff-hunk";
    if (/^```/.test(line)) return "diff-line diff-fence";
    if (/^\+(?!\+\+)/.test(line)) return "diff-line diff-add";
    if (/^-(?!--)/.test(line)) return "diff-line diff-remove";
    return "diff-line diff-context";
  }

  // Убираем обёртку ```diff / ``` — она нужна была модели как подсказка
  // формата, пользователю показывать тройные кавычки ни к чему.
  function stripFences(text) {
    return text.replace(/^```diff\s*\n?/gm, "").replace(/^```\s*$/gm, "");
  }

  window.renderAgentAnswer = function (text) {
    if (!text) return "";
    const lines = stripFences(text).split("\n");
    return (
      '<div class="diff-view">' +
      lines.map((line) => `<div class="${lineClass(line)}">${escapeHtml(line) || "&nbsp;"}</div>`).join("") +
      "</div>"
    );
  };
})();
