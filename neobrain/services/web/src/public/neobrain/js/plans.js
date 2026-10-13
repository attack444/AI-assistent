// Логика страницы тарифов: переключатель «Месяц/Год −20%» и калькулятор.
(function () {
  var MONTH_PRICES = { starter: 490, pro: 1490 };
  var YEAR_DISCOUNT = 0.8;

  function fmt(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  }

  // --- Переключатель периода ---
  var btns = document.querySelectorAll(".plans-toggle-btn");
  var periodLabels = document.querySelectorAll("[data-plan-period]");
  var monthPrices = document.querySelectorAll("[data-plan-price-month]");
  var yearPrices = document.querySelectorAll("[data-plan-price-year]");
  var perMonths = document.querySelectorAll("[data-plan-per-month]");
  var payBtns = document.querySelectorAll("[data-pay-product]");
  var current = "month";

  function applyPeriod(period) {
    current = period;
    btns.forEach(function (b) {
      var active = b.getAttribute("data-period") === period;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", active ? "true" : "false");
    });
    var isYear = period === "year";
    monthPrices.forEach(function (el) { el.hidden = isYear; });
    yearPrices.forEach(function (el) { el.hidden = !isYear; });
    perMonths.forEach(function (el) { el.hidden = !isYear; });
    periodLabels.forEach(function (el) { el.textContent = isYear ? "год" : "месяц"; });

    // Кнопки оплаты: product на бэкенде всегда subscription_starter/subscription_pro,
    // период передаём отдельным атрибутом data-pay-period. Меняем только текст.
    payBtns.forEach(function (btn) {
      var product = btn.getAttribute("data-pay-product") || "";
      var plan = product.indexOf("pro") !== -1 ? "pro" : product.indexOf("starter") !== -1 ? "starter" : null;
      if (!plan) return; // кнопки не-подписок не трогаем
      var price = isYear
        ? Math.round(MONTH_PRICES[plan] * 12 * YEAR_DISCOUNT)
        : MONTH_PRICES[plan];
      btn.setAttribute("data-pay-period", isYear ? "year" : "month");
      var label = btn.textContent.replace(/\d[\d\s]*₽/g, fmt(price) + " ₽");
      btn.textContent = label;
    });
  }

  btns.forEach(function (b) {
    b.addEventListener("click", function () { applyPeriod(b.getAttribute("data-period")); });
  });
  applyPeriod(current); // инициализация: проставляет data-pay-period на кнопках

  // --- Калькулятор: задачи в месяц → рекомендованный тариф ---
  var range = document.getElementById("plansCalcTasks");
  var val = document.getElementById("plansCalcVal");
  var result = document.getElementById("plansCalcResult");
  if (range && val && result) {
    var FREE_TASKS = 50;
    var STARTER_TASKS = 200;
    var AVG_COST = 2; // средняя стоимость типовой правки в ₽ (токены)

    function updateCalc() {
      var n = Number(range.value);
      val.textContent = String(n);
      var cost = n * AVG_COST;
      var html = "";
      if (n <= FREE_TASKS) {
        html = "<b>Free</b> — до 50 задач/мес. На " + n + " задач хватает бесплатных 100 ₽ на балансе.";
      } else if (n <= STARTER_TASKS) {
        html = "<b>Starter</b> — до 200 задач/мес. " + n + " задач ≈ " + fmt(cost) + " ₽/мес на токены. Подписка 490 ₽/мес окупается при ~245 задачах.";
      } else {
        html = "<b>Pro</b> — до 1000 задач/мес. " + n + " задач ≈ " + fmt(cost) + " ₽/мес на токены. Pro (1490 ₽/мес) выгоден при регулярной сложной работе — и с годовой скидкой 20% ещё дешевле.";
      }
      result.innerHTML = html;
    }
    range.addEventListener("input", updateCalc);
    updateCalc();
  }
})();
