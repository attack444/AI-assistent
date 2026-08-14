// =============================================================================
//  Упаковка карты под токен-бюджет (паттерн Aider, шаг 3): бинарным поиском
//  берём максимум топ-символов, которые влезают в budgetTokens.
// =============================================================================
const estimateTokens = (s) => Math.ceil((s || "").length / 4);

// ranked: массив записей (уже отсортированных по важности).
// render(subset) -> строка карты. Возвращаем максимальный префикс, что влезает.
function fitToBudget(ranked, budgetTokens, render) {
  if (ranked.length === 0) return { text: "", used: 0 };
  // Быстрая проверка: всё влезает?
  if (estimateTokens(render(ranked)) <= budgetTokens) {
    return { text: render(ranked), used: ranked.length };
  }
  let lo = 0, hi = ranked.length, best = "";
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const text = render(ranked.slice(0, mid));
    if (estimateTokens(text) <= budgetTokens) { best = text; lo = mid; }
    else hi = mid - 1;
  }
  return { text: best, used: lo };
}

module.exports = { fitToBudget, estimateTokens };
