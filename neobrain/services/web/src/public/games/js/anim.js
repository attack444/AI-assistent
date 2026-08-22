// Появление карточек при прокрутке (IntersectionObserver) — лёгкая анимация.
const io = new IntersectionObserver(
  (entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) {
        e.target.classList.add("visible");
        io.unobserve(e.target);
      }
    });
  },
  { threshold: 0.15 }
);
document.querySelectorAll(".reveal").forEach((el) => io.observe(el));

// 3D-tilt карточек игр (добавлено Roo). Лёгкий наклон за курсором,
// отключается на тач-устройствах и при prefers-reduced-motion.
(function () {
  if (window.matchMedia("(hover: none)").matches) return; // тач
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var cards = document.querySelectorAll(".game-card");
  if (!cards.length) return;

  var MAX = 8; // макс. градусов наклона

  function onMove(e) {
    var card = e.currentTarget;
    var r = card.getBoundingClientRect();
    var px = (e.clientX - r.left) / r.width;
    var py = (e.clientY - r.top) / r.height;
    card.style.setProperty("--ry", ((px - 0.5) * 2 * MAX).toFixed(2) + "deg");
    card.style.setProperty("--rx", ((0.5 - py) * 2 * MAX).toFixed(2) + "deg");
    card.style.setProperty("--ty", "-3px");
  }
  function onLeave(e) {
    var card = e.currentTarget;
    card.style.setProperty("--rx", "0deg");
    card.style.setProperty("--ry", "0deg");
    card.style.setProperty("--ty", "0px");
  }

  cards.forEach(function (card) {
    card.addEventListener("mousemove", onMove);
    card.addEventListener("mouseleave", onLeave);
  });
})();


// ПУНКТ 3 (добавлено Roo): stagger-каскад карточек + параллакс hero.
(function () {
  // ---- Stagger: нумеруем .reveal-элементы переменной --i ----
  document.querySelectorAll(".reveal").forEach(function (el, idx) {
    el.style.setProperty("--i", idx);
  });

  // ---- Параллакс hero при скролле (только десктоп, без reduced-motion) ----
  var hero = document.querySelector(".game-hero");
  if (!hero) return;
  if (window.matchMedia("(hover: none)").matches) return; // тач
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var ticking = false;
  function update() {
    var y = window.scrollY;
    if (y < 100) {
      var k = Math.min(y / 400, 1); // 0..1
      hero.style.setProperty("--gpy", (-k * 30).toFixed(1) + "px");
      hero.style.setProperty("--gpx", "0px");
      hero.style.setProperty("--g1y", (k * 24).toFixed(1) + "px");
      hero.style.setProperty("--g1x", "0px");
      hero.style.setProperty("--g2y", (-k * 16).toFixed(1) + "px");
      hero.style.setProperty("--g2x", "0px");
    } else {
      hero.style.setProperty("--gpy", "-30px");
      hero.style.setProperty("--gpx", "0px");
      hero.style.setProperty("--g1y", "24px");
      hero.style.setProperty("--g1x", "0px");
      hero.style.setProperty("--g2y", "-16px");
      hero.style.setProperty("--g2x", "0px");
    }
    ticking = false;
  }
  window.addEventListener("scroll", function () {
    if (!ticking) {
      requestAnimationFrame(update);
      ticking = true;
    }
  }, { passive: true });
  update();
})();



// ПУНКТ 5 (добавлено Roo): ripple-волна при клике.
(function () {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (window.matchMedia("(hover: none)").matches) return; // тач

  var btns = document.querySelectorAll(".btn, .btn-ghost, .filter-chip");
  if (!btns.length) return;

  btns.forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      var rect = btn.getBoundingClientRect();
      var d = Math.max(rect.width, rect.height);
      var ink = document.createElement("span");
      ink.className = "ripple-ink";
      ink.style.width = ink.style.height = d + "px";
      ink.style.left = e.clientX - rect.left - d / 2 + "px";
      ink.style.top = e.clientY - rect.top - d / 2 + "px";
      btn.appendChild(ink);
      ink.addEventListener("animationend", function () { ink.remove(); });
    });
  });
})();



/* ПУНКТ 6: initAtmosphere — spotlight за курсором + элементы атмосферы */
(function () {
  if (!document.body) return;
  if (document.querySelector(".neo-aurora")) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const noHover = window.matchMedia("(hover: none)").matches;
  const wrap = document.body;
  function mk(cls) {
    const el = document.createElement("div");
    el.className = cls;
    el.setAttribute("aria-hidden", "true");
    return el;
  }
  const aurora = mk("neo-aurora");
  const vignette = mk("neo-vignette");
  const spot = mk("neo-spotlight");
  wrap.appendChild(aurora);
  wrap.appendChild(vignette);
  wrap.appendChild(spot);
  requestAnimationFrame(function () {
    aurora.classList.add("is-on");
    vignette.classList.add("is-on");
  });
  if (reduce || noHover) return;
  let raf = 0;
  window.addEventListener("pointermove", function (e) {
    if (raf) return;
    raf = requestAnimationFrame(function () {
      raf = 0;
      spot.style.setProperty("--sx", e.clientX + "px");
      spot.style.setProperty("--sy", e.clientY + "px");
      spot.classList.add("is-on");
    });
  }, { passive: true });
  document.addEventListener("mouseleave", function () {
    spot.classList.remove("is-on");
  });
  window.addEventListener("blur", function () {
    spot.classList.remove("is-on");
  });
})();
