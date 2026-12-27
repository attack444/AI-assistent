// =============================================================================
//  Атрибуция рекламы: UTM-метки и первый referrer → аккаунт.
//
//  При первом заходе по рекламной ссылке head.ejs кладёт utm_* и referrer в
//  httpOnly-куку nb_utm (30 дней, last-click). При регистрации (email/VK/Яндекс/
//  VK Mini App) эти значения пишутся в поля User.utmSource/…/firstReferrer —
//  чтобы видеть, какая кампания привела платящего клиента (и в Метрике, и в БД).
// =============================================================================

const UTM_COOKIE = "nb_utm";
const UTM_KEYS = ["utmSource", "utmMedium", "utmCampaign", "utmTerm", "utmContent"];

// Прочитать и провалидировать атрибуцию из куки. Всё — строка ≤ 120 симв.,
// иначе вырезаем (защита от раздувания и мусора). Возвращает только поля,
// которые реально заданы (чтобы не писать пустые строки в БД).
function attributionFromRequest(req) {
  const out = {};
  try {
    const raw = req && req.cookies ? req.cookies[UTM_COOKIE] : null;
    if (!raw) return out;
    let obj = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!obj || typeof obj !== "object") return out;
    for (const key of UTM_KEYS) {
      const v = obj[key];
      if (typeof v === "string" && v.trim()) out[key] = v.trim().slice(0, 120);
    }
    if (typeof obj.firstReferrer === "string" && obj.firstReferrer.trim()) {
      out.firstReferrer = obj.firstReferrer.trim().slice(0, 300);
    }
  } catch (e) {
    /* битая кука — просто без атрибуции */
  }
  return out;
}

module.exports = { attributionFromRequest, UTM_COOKIE };
