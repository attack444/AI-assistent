// =============================================================================
//  Виджет-консультант NeoBrain для опубликованных сайтов клиентов.
//  Подключается как <script src=".../site-widget.js" data-project="..."></script>.
//  Общается с https://neobrain.site/api/widget/chat (CORS, без куки).
// =============================================================================
(function () {
  "use strict";
  var script = document.currentScript;
  var projectId = script && script.getAttribute("data-project");
  if (!projectId || !/^[a-zA-Z0-9_-]{1,64}$/.test(projectId)) return;
  if (document.getElementById("neobrain-widget-host")) return;

  var apiOrigin = "https://neobrain.site";
  try { apiOrigin = new URL(script.src).origin; } catch (e) {}

  var host = document.createElement("div");
  host.id = "neobrain-widget-host";
  host.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:2147483646;";
  document.body.appendChild(host);

  var root = host.attachShadow({ mode: "open" });
  root.innerHTML =
    '<style>' +
    ':host{all:initial}' +
    '.b{width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;background:linear-gradient(135deg,#818cf8,#22d3ee);color:#fff;font-size:24px;box-shadow:0 10px 28px rgba(0,0,0,.28);display:flex;align-items:center;justify-content:center}' +
    '.b:hover{transform:translateY(-1px)}' +
    '.p{position:absolute;left:0;bottom:68px;width:340px;max-width:calc(100vw - 32px);height:460px;max-height:calc(100vh - 120px);background:#141418;color:#f4f4f5;border:1px solid #2f2f36;border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.45);display:flex;flex-direction:column;overflow:hidden;font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}' +
    '.p[hidden]{display:none}' +
    '.h{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid #2a2a30;background:#191920}' +
    '.h b{font-size:13px}.h small{display:block;color:#8b8b98;font-weight:400;font-size:11px;margin-top:2px}' +
    '.x{background:none;border:0;color:#a1a1aa;font-size:18px;cursor:pointer;padding:4px 6px}' +
    '.m{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px}' +
    '.msg{max-width:88%;padding:8px 10px;border-radius:12px;white-space:pre-wrap;word-break:break-word}' +
    '.ai{background:#22222a;align-self:flex-start;border-bottom-left-radius:4px}' +
    '.me{background:#6366f1;align-self:flex-end;border-bottom-right-radius:4px}' +
    '.f{display:flex;gap:6px;padding:10px;border-top:1px solid #2a2a30;background:#191920}' +
    '.f input{flex:1;min-width:0;background:#0f0f13;border:1px solid #33333c;border-radius:9px;color:#fff;padding:9px 10px;font:13px inherit;outline:none}' +
    '.f input:focus{border-color:#818cf8}' +
    '.f button{background:#818cf8;border:0;color:#fff;border-radius:9px;padding:0 12px;font-weight:700;cursor:pointer}' +
    '.f button:disabled{opacity:.5;cursor:default}' +
    '@media(max-width:520px){.p{width:calc(100vw - 32px);height:min(460px,calc(100vh - 120px))}}' +
    '</style>' +
    '<button class="b" id="nbOpen" aria-label="Открыть AI-консультанта">💬</button>' +
    '<div class="p" id="nbPanel" hidden>' +
    '<div class="h"><div><b>AI-консультант</b><small>Отвечает по содержанию сайта</small></div><button class="x" id="nbClose" aria-label="Закрыть">✕</button></div>' +
    '<div class="m" id="nbMessages"><div class="msg ai">Здравствуйте! Спросите про услуги, цены или запись — подскажу по сайту.</div></div>' +
    '<form class="f" id="nbForm"><input id="nbInput" placeholder="Ваш вопрос…" maxlength="1000" autocomplete="off"><button type="submit" id="nbSend">→</button></form>' +
    '</div>';

  var panel = root.getElementById("nbPanel");
  var messages = root.getElementById("nbMessages");
  var input = root.getElementById("nbInput");
  var send = root.getElementById("nbSend");
  var history = [];

  function add(role, text) {
    var div = document.createElement("div");
    div.className = "msg " + role;
    div.textContent = text;
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
  }

  root.getElementById("nbOpen").addEventListener("click", function () {
    panel.hidden = false;
    input.focus();
  });
  root.getElementById("nbClose").addEventListener("click", function () { panel.hidden = true; });

  root.getElementById("nbForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    var text = input.value.trim();
    if (!text || send.disabled) return;
    input.value = "";
    add("me", text);
    history.push({ role: "user", content: text });
    send.disabled = true;
    var typing = document.createElement("div");
    typing.className = "msg ai";
    typing.textContent = "Печатает…";
    messages.appendChild(typing);
    messages.scrollTop = messages.scrollHeight;
    try {
      var r = await fetch(apiOrigin + "/api/widget/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: projectId, message: text, history: history.slice(-6) }),
      });
      var d = await r.json().catch(function () { return {}; });
      typing.remove();
      if (!r.ok) throw new Error(d.error || "Ошибка");
      add("ai", d.answer || "Не удалось ответить.");
      history.push({ role: "assistant", content: d.answer || "" });
    } catch (err) {
      typing.remove();
      add("ai", "Не удалось ответить. Попробуйте позже или напишите нам.");
    } finally {
      send.disabled = false;
      input.focus();
    }
  });
})();
