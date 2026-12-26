// Кнопки «Оплатить» → Robokassa (через /api/payments/checkout).
(function () {
  async function startPay(product, extra = {}, btn = null) {
    const msg = document.querySelector("[data-pay-msg]");
    // Двойной клик = два чекаута: блокируем кнопку до ответа сервера.
    if (btn) {
      btn.disabled = true;
      btn.classList.add("pay-loading");
    }
    if (msg) msg.textContent = "Перенаправляем на оплату…";
    try {
      const res = await nbFetch("/api/payments/checkout", {
        method: "POST",
        body: JSON.stringify({ product, ...extra }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          location.href = "/neobrain/login?from=" + (document.body.classList.contains("games") ? "games" : "neobrain");
          return;
        }
        throw new Error(data.error || "Ошибка оплаты");
      }
      window.safeYmGoal("pay_start");
      location.href = data.paymentUrl;
    } catch (e) {
      if (msg) msg.textContent = e.message || "Не удалось начать оплату";
    } finally {
      if (btn) {
        btn.classList.remove("pay-loading");
        btn.disabled = false;
      }
    }
  }

  document.querySelectorAll("[data-pay-product]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      const product = btn.getAttribute("data-pay-product");
      const amount = btn.getAttribute("data-pay-amount");
      const slug = btn.getAttribute("data-pay-game-slug");
      const period = btn.getAttribute("data-pay-period");
      const extra = {};
      if (amount) extra.amountRub = Number(amount);
      if (slug) extra.gameSlug = slug;
      if (period) extra.period = period;
      startPay(product, extra, btn);
    });
  });

  window.nbStartPay = startPay;
})();
