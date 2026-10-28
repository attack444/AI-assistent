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

module.exports = { runEval, CASES };
