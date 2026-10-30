// =============================================================================
//  IDE: перетаскивание границ между колонками (чат ↔ проводник ↔ превью).
//
//  Как работает:
//    * ширины колонок заданы CSS-переменными --ide-chat-w и --ide-explorer-w
//      (см. chat.ejs, .ide-layout);
//    * здесь создаются две ручки, которые позиционируются по ФАКТИЧЕСКИМ
//      границам панелей, поэтому сама сетка не меняется и вёрстка не прыгает;
//    * перетаскивание меняет переменные и запоминает ширины в localStorage;
//    * двойной клик по ручке — сброс к умолчанию;
//    * с клавиатуры: ←/→ двигают на 16px, Home — сброс (ручка фокусируемая).
//
//  Ограничения (чтобы нельзя схлопнуть панель): чат 300…760, проводник
//  200…620, превью не уже 320px с учётом ширины окна.
// =============================================================================
(function () {
  "use strict";

  var LIMITS = {
    chat: { min: 300, max: 760, def: 380, varName: "--ide-chat-w" },
    explorer: { min: 200, max: 620, def: 290, varName: "--ide-explorer-w" },
  };
  var PREVIEW_MIN = 320;
  var STORE_KEY = "nb:ide:cols";

  function layout() {
    return document.querySelector(".ide-layout");
  }

  function readSaved() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return {};
      var o = JSON.parse(raw);
      return o && typeof o === "object" ? o : {};
    } catch (e) {
      return {};
    }
  }

  function save(cols) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(cols));
    } catch (e) {
      /* приватный режим — просто не запоминаем, работать это не мешает */
    }
  }

  function px(v, fallback) {
    var n = parseFloat(v);
    return isFinite(n) ? n : fallback;
  }

  function applyVars(cols) {
    var root = layout();
    if (!root) return;
    root.style.setProperty(LIMITS.chat.varName, Math.round(cols.chat) + "px");
    root.style.setProperty(LIMITS.explorer.varName, Math.round(cols.explorer) + "px");
  }

  function currentCols() {
    var root = layout();
    if (!root) return { chat: LIMITS.chat.def, explorer: LIMITS.explorer.def };
    var cs = getComputedStyle(root);
    return {
      chat: px(cs.getPropertyValue("--ide-chat-w"), LIMITS.chat.def),
      explorer: px(cs.getPropertyValue("--ide-explorer-w"), LIMITS.explorer.def),
    };
  }

  // Максимум для колонки с учётом того, что превью не должно стать слишком узким.
  function maxFor(which, cols) {
    var root = layout();
    var total = root ? root.clientWidth : window.innerWidth;
    var other = which === "chat" ? cols.explorer : cols.chat;
    var room = total - other - PREVIEW_MIN - 40; // 40 — отступы и промежутки
    return Math.max(LIMITS[which].min, Math.min(LIMITS[which].max, room));
  }

  function clamp(which, value, cols) {
    var lo = LIMITS[which].min;
    var hi = maxFor(which, cols);
    return Math.min(hi, Math.max(lo, value));
  }

  function makeHandle(which) {
    var el = document.createElement("div");
    el.className = "ide-resizer";
    el.setAttribute("data-col", which);
    el.setAttribute("role", "separator");
    el.setAttribute("aria-orientation", "vertical");
    el.setAttribute("aria-label", "Изменить ширину панели: " + which);
    el.setAttribute("tabindex", "0");
    el.title = "Потяните, чтобы изменить ширину. Двойной клик — сброс.";
    return el;
  }

  function positionHandles(handles) {
    var root = layout();
    if (!root) return;
    var main = root.querySelector(".ide-main");
    var explorer = root.querySelector(".ide-explorer");
    if (!main || !explorer) return;
    var base = root.getBoundingClientRect();
    // Граница между чатом и проводником — правый край чата + половина зазора.
    handles.chat.style.left = Math.round(main.getBoundingClientRect().right - base.left + 5) + "px";
    // Граница между проводником и превью — правый край проводника.
    handles.explorer.style.left = Math.round(explorer.getBoundingClientRect().right - base.left + 5) + "px";
  }

  function init() {
    var root = layout();
    if (!root || root.dataset.resizersReady === "1") return;
    if (!root.querySelector(".ide-main") || !root.querySelector(".ide-explorer")) return;

    root.dataset.resizersReady = "1";

    var saved = readSaved();
    var cols = {
      chat: clamp("chat", px(saved.chat, LIMITS.chat.def), { chat: 0, explorer: px(saved.explorer, LIMITS.explorer.def) }),
      explorer: px(saved.explorer, LIMITS.explorer.def),
    };
    cols.explorer = clamp("explorer", cols.explorer, cols);
    cols.chat = clamp("chat", cols.chat, cols);
    applyVars(cols);

    var handles = { chat: makeHandle("chat"), explorer: makeHandle("explorer") };
    root.appendChild(handles.chat);
    root.appendChild(handles.explorer);
    positionHandles(handles);

    function commit(next) {
      cols = { chat: clamp("chat", next.chat, next), explorer: clamp("explorer", next.explorer, next) };
      applyVars(cols);
      positionHandles(handles);
      save(cols);
    }

    function startDrag(which, ev) {
      ev.preventDefault();
      var startX = ev.clientX;
      var start = { chat: cols.chat, explorer: cols.explorer };
      var h = handles[which];
      h.classList.add("is-dragging");
      document.body.classList.add("ide-resizing");

      function onMove(e) {
        var dx = e.clientX - startX;
        var next = { chat: start.chat, explorer: start.explorer };
        next[which] = start[which] + dx;
        // применяем на ходу, но без записи в localStorage на каждый пиксель
        cols = { chat: clamp("chat", next.chat, next), explorer: clamp("explorer", next.explorer, next) };
        applyVars(cols);
        positionHandles(handles);
      }

      function onUp() {
        h.classList.remove("is-dragging");
        document.body.classList.remove("ide-resizing");
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        save(cols);
      }

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    }

    Object.keys(handles).forEach(function (which) {
      var h = handles[which];

      h.addEventListener("pointerdown", function (ev) {
        if (ev.button !== 0) return;
        startDrag(which, ev);
      });

      h.addEventListener("dblclick", function () {
        commit(
          which === "chat"
            ? { chat: LIMITS.chat.def, explorer: cols.explorer }
            : { chat: cols.chat, explorer: LIMITS.explorer.def }
        );
      });

      h.addEventListener("keydown", function (ev) {
        var step = ev.shiftKey ? 48 : 16;
        if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
          ev.preventDefault();
          var delta = ev.key === "ArrowRight" ? step : -step;
          var next = { chat: cols.chat, explorer: cols.explorer };
          next[which] += delta;
          commit(next);
        } else if (ev.key === "Home") {
          ev.preventDefault();
          commit(
            which === "chat"
              ? { chat: LIMITS.chat.def, explorer: cols.explorer }
              : { chat: cols.chat, explorer: LIMITS.explorer.def }
          );
        }
      });
    });

    var raf = 0;
    window.addEventListener("resize", function () {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(function () {
        positionHandles(handles);
        commit(cols);
      });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  // Панели могут появиться позже (после выбора проекта / перерисовки), поэтому
  // подстраховываемся и пробуем ещё раз при изменениях в контейнере.
  window.addEventListener("load", init);
  window.NBideResizers = { init: init };
})();
