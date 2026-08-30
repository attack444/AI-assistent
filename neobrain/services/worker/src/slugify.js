// =============================================================================
//  slugify — транслитерация заголовка в URL-адрес (для статей блога 5mb2).
//  Копия utils/slugify.js из web-сервиса (воркер собирается отдельным
//  контейнером и не имеет доступа к services/web/src). Волна 7.
// =============================================================================

const TRANSLIT = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z",
  и: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh",
  щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "iu", я: "ia",
};

function translitChar(ch) {
  const lower = ch.toLowerCase();
  const out = TRANSLIT[lower];
  if (out !== undefined) return out;
  return lower;
}

function slugify(input) {
  const s = String(input == null ? "" : input).trim().toLowerCase();
  let out = "";
  let lastDash = false;
  for (const ch of s) {
    let c = translitChar(ch);
    if (/[a-z0-9]/.test(c)) {
      out += c;
      lastDash = false;
    } else {
      if (!lastDash && out.length) {
        out += "-";
        lastDash = true;
      }
    }
  }
  out = out.replace(/^-+|-+$/g, "");
  return (out || "news").slice(0, 80);
}

module.exports = { slugify, translitChar };
