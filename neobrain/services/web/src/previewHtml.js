// =============================================================================
//  Серверная очистка HTML для превью в IDE (2026-10-31).
//
//  Зачем на сервере, а не в клиенте: iframe превью отдаётся с CSP `sandbox`
//  (opaque origin), поэтому родительская страница НЕ может читать/править его
//  DOM. Чистка и тема должны быть в HTML до отдачи.
//
//  Что делаем:
//   - убираем рекламную плашку «Этот сайт создан ИИ…» (utm_source=watermark);
//   - убираем скрипты виджета-консультанта и трекера;
//   - добавляем тему IDE (только к страницам без своих стилей — :where()
//     имеет нулевую специфичность, поэтому CSS проекта важнее).
//
//  Публичная раздача /p/<id>/ без ?preview=1 не меняется.
// =============================================================================

const THEME_CSS = {
  dark:
    ":where(html){color-scheme:dark;background:#09090b}" +
    ":where(body){background:transparent;color:#fafafa}",
  light:
    ":where(html){color-scheme:light;background:#f8fafc}" +
    ":where(body){background:transparent;color:#0f172a}",
};

function normalizeTheme(theme) {
  return String(theme || "").toLowerCase() === "light" ? "light" : "dark";
}

// Чистит HTML и внедряет тему. Возвращает строку; не бросает на странной
// разметке — максимум не найдёт что заменить.
function cleanPreviewHtml(html, theme) {
  let out = String(html == null ? "" : html);
  // Плашка-водяной знак (может занимать несколько строк).
  out = out.replace(/<a\b[^>]*utm_source=watermark[\s\S]*?<\/a>/gi, "");
  out = out.replace(/<!--\s*neobrain-watermark[\s\S]*?-->/gi, "");
  // Скрипты, которые добавляют виджет/трекер в опубликованный сайт.
  out = out.replace(/<script\b[^>]*site-widget\.js[^>]*>\s*<\/script>/gi, "");
  out = out.replace(/<script\b[^>]*track\.js[^>]*>\s*<\/script>/gi, "");
  out = out.replace(/<!--\s*neobrain-widget[\s\S]*?-->/gi, "");

  const style = `<style id="nb-preview-theme">${THEME_CSS[normalizeTheme(theme)]}</style>`;
  if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, style + "</head>");
  } else if (/<body\b[^>]*>/i.test(out)) {
    out = out.replace(/<body\b[^>]*>/i, (m) => m + style);
  } else {
    out = style + out;
  }
  return out;
}

module.exports = { cleanPreviewHtml, normalizeTheme, THEME_CSS };
