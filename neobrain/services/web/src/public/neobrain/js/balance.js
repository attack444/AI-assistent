// Баланс (Figma v2): быстрые суммы, табы истории, запуск оплаты.
(function () {
  "use strict";

  function initTopup() {
    const amount = document.getElementById("balanceTopupAmount");
    const buttons = Array.from(document.querySelectorAll("[data-balance-topup]"));
    const msg = document.getElementById("balancePayMsg");
    function setAmount(value) {
      if (!amount) return;
      amount.value = String(value);
      buttons.forEach((b) => b.classList.toggle("is-active", b.dataset.balanceTopup === String(value)));
    }
    buttons.forEach((btn) => {
      btn.addEventListener("click", () => setAmount(btn.dataset.balanceTopup));
    });
    amount?.addEventListener("input", () => {
      buttons.forEach((b) => b.classList.toggle("is-active", b.dataset.balanceTopup === amount.value));
    });
    document.getElementById("balancePay")?.addEventListener("click", () => {
      const sum = Number(amount && amount.value);
      if (!Number.isFinite(sum) || sum < 100 || sum > 50000) {
        if (msg) msg.textContent = "Сумма — от 100 до 50 000 ₽";
        return;
      }
      if (msg) msg.textContent = "";
      if (typeof window.nbStartPay === "function") {
        window.nbStartPay("balance_topup", { amountRub: sum });
      } else if (msg) {
        msg.textContent = "Оплата временно недоступна";
      }
    });
  }

  function initTabs() {
    const tabs = Array.from(document.querySelectorAll("[data-balance-tab]"));
    const panels = { operations: document.getElementById("balanceOperations"), usage: document.getElementById("balanceUsage") };
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        tabs.forEach((t) => { t.classList.toggle("is-active", t === tab); t.setAttribute("aria-selected", String(t === tab)); });
        Object.entries(panels).forEach(([key, panel]) => { if (panel) panel.hidden = key !== tab.dataset.balanceTab; });
      });
    });
  }

  function init() { initTopup(); initTabs(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
