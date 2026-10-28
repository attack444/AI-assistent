// =============================================================================
//  Мини-eval качества ИИ: 6 типовых задач, проверка структуры ответа.
//  Запуск: GET /api/admin/ai-eval?limit=3 (админ). Стоимость — копейки.
// =============================================================================
const llm = require("./llm");

const CASES = [
  {
    id: "button",
    prompt: "Верни только HTML-фрагмент: кнопка «Заказать» с классом btn-primary. Без пояснений.",
    check: (t) => /<button[^>]*class=["'][^"']*btn-primary/i.test(t) && /Заказать/.test(t),
  },
  {
    id: "responsive",
    prompt: "Верни только CSS: медиазапрос для экранов до 640px, который уменьшает отступы .card до 12px. Без пояснений.",
    check: (t) => /@media[^{]*640px/i.test(t) && /\.card/.test(t),
  },
  {
    id: "seo-meta",
    prompt: "Верни только HTML-теги head для страницы «Кофейня Утро»: title и meta description. Без пояснений.",
    check: (t) => /<title>[^<]*Кофейня/i.test(t) && /<meta[^>]+name=["']description["']/i.test(t),
  },
  {
    id: "fix-typo",
    prompt: "Исправь текст и верни только исправленную строку: «Мы делаем сайты быстро и качествено». Без пояснений.",
    check: (t) => /качественно/i.test(t) && !/качествено/i.test(t.replace(/качественно/gi, "")),
  },
  {
    id: "form",
    prompt: "Верни только HTML-форму заявки: поля name и phone, кнопка «Отправить». Без пояснений.",
    check: (t) => /<form/i.test(t) && /name=["']phone["']/i.test(t) && /Отправить/.test(t),
  },
  {
    id: "plain-russian",
    prompt: "Объясни в одном предложении, что такое деплой сайта, простыми словами. Без списков.",
    check: (t) => t.length > 20 && t.length < 300 && !/^\s*[-*]/m.test(t),
  },
  {
    id: "heading-edit",
    prompt: "Дан HTML: <h1>Старый заголовок</h1>. Замени текст на «Новый заголовок» и верни только HTML. Без пояснений.",
    check: (t) => /<h1[^>]*>\s*Новый заголовок\s*<\/h1>/i.test(t),
  },
  {
    id: "nav",
    prompt: "Верни только HTML-навигацию с тремя ссылками: Главная, Услуги, Контакты. Без пояснений.",
    check: (t) => /<nav/i.test(t) && /Главная/.test(t) && /Услуги/.test(t) && /Контакты/.test(t) && (t.match(/<a\s/gi) || []).length >= 3,
  },
  {
    id: "footer",
    prompt: "Верни только HTML-футер с копирайтом «© 2026 Кофейня Утро». Без пояснений.",
    check: (t) => /<footer/i.test(t) && /©\s*2026/.test(t) && /Кофейня Утро/.test(t),
  },
  {
    id: "card",
    prompt: "Верни только HTML-карточку товара: div с классом card, заголовок h3 «Капучино» и цена 250 ₽. Без пояснений.",
    check: (t) => /class=["'][^"']*card/i.test(t) && /<h3[^>]*>\s*Капучино\s*<\/h3>/i.test(t) && /250/.test(t),
  },
  {
    id: "color",
    prompt: "Дан CSS: .btn { background: #111; }. Замени цвет на #4f46e5 и верни только CSS. Без пояснений.",
    check: (t) => /\.btn/.test(t) && /#4f46e5/i.test(t) && !/#111\b/i.test(t),
  },
  {
    id: "mobile-font",
    prompt: "Верни только CSS: медиазапрос до 480px, который задаёт body font-size 15px. Без пояснений.",
    check: (t) => /@media[^{]*480px/i.test(t) && /body/.test(t) && /font-size\s*:\s*15px/i.test(t),
  },
  {
    id: "img-alt",
    prompt: "Верни только HTML картинки: src=\"coffee.jpg\", alt=\"Чашка кофе на столе\", loading=\"lazy\". Без пояснений.",
    check: (t) => /<img/i.test(t) && /src=["']coffee\.jpg["']/i.test(t) && /alt=["'][^"']*кофе/i.test(t) && /loading=["']lazy["']/i.test(t),
  },
  {
    id: "og",
    prompt: "Верни только meta-теги Open Graph для страницы «Кофейня Утро»: og:title и og:description. Без пояснений.",
    check: (t) => /property=["']og:title["']/i.test(t) && /property=["']og:description["']/i.test(t),
  },
  {
    id: "canonical",
    prompt: "Верни только HTML link rel=canonical для https://utro.example/. Без пояснений.",
    check: (t) => /<link[^>]+rel=["']canonical["']/i.test(t) && /https:\/\/utro\.example\//i.test(t),
  },
  {
    id: "phone-link",
    prompt: "Верни только HTML-ссылку для телефона +7 996 018-37-43 с tel:. Без пояснений.",
    check: (t) => /href=["']tel:/i.test(t) && /\+7/.test(t),
  },
  {
    id: "email-link",
    prompt: "Верни только HTML-ссылку mailto:hello@neobrain.site с текстом «Написать». Без пояснений.",
    check: (t) => /href=["']mailto:hello@neobrain\.site["']/i.test(t) && /Написать/.test(t),
  },
  {
    id: "required",
    prompt: "Верни только HTML-поле email с атрибутом required и placeholder «Email». Без пояснений.",
    check: (t) => /<input/i.test(t) && /type=["']email["']/i.test(t) && /required/i.test(t),
  },
  {
    id: "table",
    prompt: "Верни только HTML-таблицу с заголовками «Услуга» и «Цена». Без пояснений.",
    check: (t) => /<table/i.test(t) && /<th[^>]*>\s*Услуга\s*<\/th>/i.test(t) && /<th[^>]*>\s*Цена\s*<\/th>/i.test(t),
  },
  {
    id: "cta-text",
    prompt: "Замени текст кнопки «Купить сейчас!!!» на «Оставить заявку» и верни только HTML-кнопку. Без пояснений.",
    check: (t) => /<button/i.test(t) && /Оставить заявку/.test(t) && !/Купить сейчас/.test(t),
  },
  {
    id: "aria",
    prompt: "Верни только HTML-кнопку с иконкой ✕ и aria-label «Закрыть». Без пояснений.",
    check: (t) => /<button/i.test(t) && /aria-label=["']Закрыть["']/i.test(t),
  },
  {
    id: "no-lorem",
    prompt: "Напиши 2 предложения о кофейне «Утро» без lorem ipsum и без списков. Только текст.",
    check: (t) => t.length > 40 && !/lorem ipsum/i.test(t) && !/^\s*[-*]/m.test(t),
  },
  {
    id: "json-ld",
    prompt: "Верни только JSON-LD для LocalBusiness с названием «Кофейня Утро». Без пояснений и без markdown.",
    check: (t) => /"@type"\s*:\s*"LocalBusiness"/i.test(t) && /Кофейня Утро/.test(t),
  },
];

async function runEval({ limit = 3 } = {}) {
  const list = CASES.slice(0, Math.max(1, Math.min(Number(limit) || 3, CASES.length)));
  const results = [];
  let passed = 0, cost = 0;
  for (const c of list) {
    const started = Date.now();
    try {
      const r = await llm.complete({
        taskType: "eval",
        temperature: 0,
        messages: [
          { role: "system", content: "Ты помогаешь проверять качество генерации. Отвечай строго по инструкции, без markdown-обёрток." },
          { role: "user", content: c.prompt },
        ],
      });
      const ok = c.check(String(r.text || ""));
      if (ok) passed++;
      cost += Number(r.costRub || 0);
      results.push({ id: c.id, ok, ms: Date.now() - started, model: r.model, sample: String(r.text || "").slice(0, 120) });
    } catch (e) {
      results.push({ id: c.id, ok: false, error: String(e.message || e).slice(0, 200), ms: Date.now() - started });
    }
  }
  return { ok: true, total: list.length, passed, failed: list.length - passed, costRub: Number(cost.toFixed(4)), results };
}

async function testFallback() {
  const started = Date.now();
  try {
    const r = await llm.complete({
      taskType: "eval",
      forceModel: "claude-3-5-sonnet",
      temperature: 0,
      messages: [{ role: "user", content: "Ответь одним словом: ок" }],
    });
    return {
      ok: true,
      requested: "claude-3-5-sonnet",
      model: r.model,
      usedFallback: !!r.usedFallback,
      costRub: Number(r.costRub || 0),
      ms: Date.now() - started,
    };
  } catch (e) {
    return { ok: false, requested: "claude-3-5-sonnet", error: String(e.message || e).slice(0, 200), ms: Date.now() - started };
  }
}

module.exports = { runEval, CASES, testFallback };
