// =============================================================================
//  Рендер ответа ИИ-чата: нормальный markdown-текст + подсвеченные diff-блоки.
//
//  Проблема, которую это решает: раньше ВЕСЬ ответ модели (даже «привет»)
//  оборачивался в diff-вид и раскрашивался по префиксу строк — обычный текст
//  превращался в серый моноширинный «diff-context», который невозможно читать.
//
//  Теперь:
//    - обычный текст/объяснения рендерятся как markdown (заголовки, списки,
//      код, ссылки, абзацы);
//    - блоки ```diff подсвечиваются построчно (зелёное/красное/заголовки);
//    - если ответ — целиком сырой git diff (без markdown), показываем его как
//      diff-вид (легаси-ответы старых моделей, вставленный пользователем diff).
//
//  ВАЖНО про кодировку: HTML-сущности (&, " и т.п.) в этом файле
//  записаны через \u-escape, чтобы в исходнике не было литеральных
//  последовательностей вида `&` — они не должны попадать в файл как есть.
// =============================================================================
(function () {
  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (ch) => ({
      "\u0026": "\u0026amp;",
      "\u003c": "\u0026lt;",
      "\u003e": "\u0026gt;",
      "\u0022": "\u0026quot;",
      "\u0027": "\u0026#39;",
    }[ch]));
  }

  // Класс строки внутри diff-блока (как в Cursor/GitHub).
  function lineClass(line) {
    if (/^diff --git/.test(line)) return "diff-line diff-file";
    if (/^(---|\+\+\+)\s/.test(line)) return "diff-line diff-file";
    if (/^@@/.test(line)) return "diff-line diff-hunk";
    if (/^\+(?!\+\+)/.test(line)) return "diff-line diff-add";
    if (/^-(?!--)/.test(line)) return "diff-line diff-remove";
    return "diff-line diff-context";
  }

  // Инлайн-разметка: код, жирный, курсив, ссылки. Работаем на уже экранированной строке.
  function inline(escaped) {
    let s = escaped;
    // Инлайн-код защищаем первым, чтобы `*` и `**` внутри него не ломались.
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
    s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, url) => {
      if (!/^(https?:|mailto:)/i.test(url)) return m; // только безопасные протоколы
      return '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + text + "</a>";
    });
    return s;
  }

  // Рендер обычного markdown-текста блоками.
  // Модель иногда печатает вызов инструмента прямо в тексте ответа:
  //   {"tool": "read_file", "args": {"path": "index.html"}}
  // Для пользователя это шум: он видит внутренний протокол вместо результата.
  // Сами вызовы приходят отдельными событиями tool_call и отображаются как
  // «🔍 Читаю файл…», поэтому из текста такие строки вырезаем. Также убираем
  // блоки ```json с одним объектом tool, если модель обернула вызов в код.
  function stripToolCalls(text) {
    return String(text || "")
      .replace(/```[a-zA-Z]*\s*\n?\s*\{\s*"tool"\s*:[\s\S]*?\}\s*\n?```/g, "")
      .replace(/^[ \t]*\{[ \t]*"tool"[ \t]*:.*\}[ \t]*$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function renderMarkdown(text) {
    text = stripToolCalls(text);
    const lines = text.split("\n");
    let html = "";
    let i = 0;
    let listType = null; // "ul" | "ol" | null
    let inPara = false;

    const closePara = () => { if (inPara) { html += "</p>"; inPara = false; } };
    const closeList = () => { if (listType) { html += "</" + listType + ">"; listType = null; } };

    while (i < lines.length) {
      const raw = lines[i];
      const trimmed = raw.trim();

      // Открытие fenced-блока ```lang
      const fence = trimmed.match(/^```(\w*)\s*$/);
      if (fence) {
        closePara(); closeList();
        const lang = fence[1].toLowerCase();
        const code = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) { code.push(lines[i]); i++; }
        i++; // закрывающая ```
        if (lang === "diff") {
          html +=
            '<div class="diff-view">' +
            code.map((l) => '<div class="' + lineClass(l) + '">' + (escapeHtml(l) || "\u0026nbsp;") + "</div>").join("") +
            "</div>";
        } else {
          html += '<pre class="md-code"><code class="language-' + (lang || 'plaintext') + '">' + escapeHtml(code.join("\n")) + "</code></pre>";
        }
        continue;
      }

      // Заголовок
      const h = trimmed.match(/^(#{1,6})\s+(.*)$/);
      if (h) {
        closePara(); closeList();
        const lvl = h[1].length;
        html += "<h" + lvl + ' class="md-h">' + inline(escapeHtml(h[2])) + "</h" + lvl + ">";
        i++;
        continue;
      }

      // Пустая строка — закрыть открытые блоки.
      if (!trimmed) { closePara(); closeList(); i++; continue; }

      // Списки
      const ul = trimmed.match(/^[-*+]\s+(.*)$/);
      const ol = trimmed.match(/^\d+[.)]\s+(.*)$/);
      if (ul || ol) {
        closePara();
        const type = ol ? "ol" : "ul";
        if (listType !== type) { closeList(); html += "<" + type + ' class="md-list">'; listType = type; }
        html += "<li>" + inline(escapeHtml((ul || ol)[1])) + "</li>";
        i++;
        continue;
      }

      // Цитата
      const bq = trimmed.match(/^>\s?(.*)$/);
      if (bq) {
        closePara(); closeList();
        html += '<blockquote class="md-quote">' + inline(escapeHtml(bq[1])) + "</blockquote>";
        i++;
        continue;
      }

      // Горизонтальная линия
      if (/^(-{3,}|\*{3,})$/.test(trimmed)) { closePara(); closeList(); html += '<hr class="md-hr">'; i++; continue; }

      // Обычный абзац: накапливаем строки до пустой строки.
      if (!inPara) { closeList(); html += "<p>"; inPara = true; }
      html += inline(escapeHtml(trimmed)) + " ";
      i++;
    }
    closePara(); closeList();
    return html;
  }

  // Ответ целиком — сырой git diff (без markdown-структуры)? Тогда diff-вид.
  function looksLikeRawDiff(t) {
    return /^diff --git\b/m.test(t) && !/```/.test(t);
  }

  function renderRawDiff(text) {
    const lines = text.split("\n");
    return (
      '<div class="diff-view">' +
      lines.map((l) => '<div class="' + lineClass(l) + '">' + (escapeHtml(l) || "\u0026nbsp;") + "</div>").join("") +
      "</div>"
    );
  }

  window.renderAgentAnswer = function (text) {
    if (!text) return "";
    const t = String(text);
    if (looksLikeRawDiff(t)) return renderRawDiff(t);
    return renderMarkdown(t);
  };
})();
