// Единая смета SEO-услуг: рыночная медиана автоматизированных платформ + токены.
const llm = require("./llm");
const seoMarket = require("./seoMarket");
const seoServices = require("./seoServices");

const SHARE = { audit: 0.8, content: 0.6, optimization: 1.0, monitoring: 1.0 };

async function quote(service, pages, url) {
  const svc = seoServices.bySlug(service);
  if (!svc) throw new Error("Неизвестная услуга");
  const pageCount = Math.max(1, Math.min(Number(pages) || 1, 500));
  const expectedOutputTokens = Math.min(8000, 700 + pageCount * 120);
  const q = await llm.quote({ taskType: "seo", inputText: "SEO " + service + " " + (url || "") + " pages=" + pageCount, expectedOutputTokens });
  const m = await seoMarket.get();
  const share = SHARE[service] || 0.08;
  const aiCost = Number(q.costRub || 0);
  let priceRub = aiCost;
  let breakdown = { aiCostRub: aiCost, marketMedianRub: null, share, pagesFactor: 1, marketPartRub: null };
  if (m && m.medianRub) {
    const pagesFactor = Math.min(1.5, 1 + Math.max(0, pageCount - 10) / 100);
    const marketPart = m.medianRub * share * pagesFactor;
    priceRub = Math.max(aiCost, marketPart);
    breakdown = { aiCostRub: aiCost, marketMedianRub: m.medianRub, share, pagesFactor: Number(pagesFactor.toFixed(2)), marketPartRub: Math.round(marketPart) };
  }
  priceRub = Math.round(priceRub / 10) * 10;
  return {
    priceRub,
    aiCostRub: aiCost,
    breakdown,
    model: q.model || null,
    markup: q.markup || null,
    pages: pageCount,
    service,
    market: m && m.medianRub ? { medianRub: m.medianRub, sample: m.sample, updatedAt: m.updatedAt } : null,
  };
}

module.exports = { quote, SHARE };
