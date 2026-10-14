// =============================================================================
//  Простой markdown → HTML для SSR страниц уроков.
//  Используется в learnController для рендера lesson.content на сервере,
//  чтобы Google (и пользователь без JS) видел контент сразу в HTML.
//
//  Поддерживает:
//    - заголовки # ## ###
//    - блоки кода ```lang ... ```
//    - инлайн-код `...`
//    - **жирный**, *курсив*
//    - нумерованные и маркированные списки
//    - ссылки [text](url)
//    - абзацы (через \n\n)
//
//  Безопасность: весь HTML в тексте экранируется, КРОМЕ содержимого блоков
//  кода (но там тоже экранируется через &lt;, &gt;, &amp;, чтобы не ломать
//  разметку).
// =============================================================================

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

function markdownToHtml(md) {
  if (!md) return "";

  // 1. Вытаскиваем блоки кода в плейсхолдеры, чтобы не применять к ним
  //    markdown-преобразования и не экранировать их через escapeHtml.
  const codeBlocks = [];
  let text = String(md).replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g, (_m, lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push({ lang: lang || "", code });
    return `\u0000CODEBLOCK${idx}\u0000`;
  });

  // 2. Экранируем HTML в остатке текста (защита от XSS).
  text = escapeHtml(text);

  // 3. Инлайн-код `...` — вытаскиваем в плейсхолдеры ПОСЛЕ escapeHtml,
  //    чтобы он не попал в жирный/курсив.
  const inlineCode = [];
  text = text.replace(/`([^`\n]+)`/g, (_m, code) => {
    const idx = inlineCode.length;
    inlineCode.push(code);
    return `\u0000INLINECODE${idx}\u0000`;
  });

  // 4. Заголовки (от большего уровня к меньшему — важно для ## и #).
  text = text.replace(/^### (.+)$/gm, "<h3>$1</h3>");
  text = text.replace(/^## (.+)$/gm, "<h2>$1</h2>");
  text = text.replace(/^# (.+)$/gm, "<h1>$1</h1>");

  // 5. Жирный и курсив.
  text = text.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");

  // 6. Ссылки [text](url) — url валидируем (только http/https/относительные).
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, url) => {
    const safe = /^(https?:\/\/|\/|#|mailto:)/i.test(url) ? url : "#";
    return `<a href="${safe}" rel="noopener">${label}</a>`;
  });

  // 7. Нумерованные списки: подряд идущие строки "1. ", "2. " и т.д.
  text = text.replace(/(?:^|\n)((?:\d+\.\s.+\n?)+)/g, (_m, block) => {
    const items = block.trim().split(/\n/).map((line) => line.replace(/^\d+\.\s/, "").trim()).filter(Boolean);
    return `\n<ol>${items.map((it) => `<li>${it}</li>`).join("")}</ol>\n`;
  });

  // 8. Маркированные списки: подряд идущие строки "- ".
  text = text.replace(/(?:^|\n)((?:-\s.+\n?)+)/g, (_m, block) => {
    const items = block.trim().split(/\n/).map((line) => line.replace(/^-\s/, "").trim()).filter(Boolean);
    return `\n<ul>${items.map((it) => `<li>${it}</li>`).join("")}</ul>\n`;
  });

  // 9. Абзацы. Разбиваем по двойным переводам строк, но не трогаем уже
  //    сформированные блоки <h1-3>, <ol>, <ul>, <pre>.
  const parts = text.split(/\n{2,}/);
  text = parts.map((p) => {
    const t = p.trim();
    if (!t) return "";
    if (/^<(h[1-6]|ol|ul|pre|blockquote|p)\b/i.test(t)) return t;
    if (t.includes("\u0000CODEBLOCK")) return t; // одиночный блок кода
    return `<p>${t.replace(/\n/g, " ")}</p>`;
  }).join("\n");

  // 10. Возвращаем блоки кода.
  text = text.replace(/\u0000CODEBLOCK(\d+)\u0000/g, (_m, idx) => {
    const { lang, code } = codeBlocks[Number(idx)];
    const cls = lang ? ` class="language-${escapeHtml(lang)}"` : "";
    return `<pre><code${cls}>${escapeHtml(code.replace(/\n$/, ""))}</code></pre>`;
  });

  // 11. Возвращаем инлайн-код.
  text = text.replace(/\u0000INLINECODE(\d+)\u0000/g, (_m, idx) => `<code>${inlineCode[Number(idx)]}</code>`);

  return text;
}

module.exports = { markdownToHtml, escapeHtml };
