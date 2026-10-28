// =============================================================================
//  Страница «API для интеграций» (личный кабинет): управление API-ключами.
//
//    #keyForm       — создать ключ (name + expiresInDays) → POST /api/integrations/keys
//    #keyList       — список своих ключей → GET /api/integrations/keys
//    #newKeyValue   — секрет показывается ОДИН раз при создании (nb_<32 hex>)
//    #newKeyClose   — закрыть блок с секретом
//    #keyMsg        — сообщения об ошибках/успехе
//
//  Использует nbFetch (добавляет CSRF-заголовок) и escapeHtml из common.js,
//  поэтому инициализация ждёт DOMContentLoaded: common.js грузится в foot.ejs
//  ПОСЛЕ этого скрипта, а nbFetch/escapeHtml нужны только на событиях клика.
// =============================================================================
(function () {
  function init() {
    var keyForm = document.getElementById("keyForm");
    var keyList = document.getElementById("keyList");
    var newKey = document.getElementById("newKey");
    var newKeyValue = document.getElementById("newKeyValue");
    var newKeyClose = document.getElementById("newKeyClose");
    var keyMsg = document.getElementById("keyMsg");
    if (!keyForm || !keyList) return;

    function showMsg(text, isError) {
      if (!keyMsg) return;
      keyMsg.textContent = text || "";
      keyMsg.hidden = !text;
      keyMsg.className = "msg " + (isError ? "site-error" : "msg-ok");
    }

    function fmtDate(iso) {
      if (!iso) return "—";
      try {
        return new Date(iso).toLocaleString("ru-RU", {
          day: "2-digit", month: "2-digit", year: "numeric",
          hour: "2-digit", minute: "2-digit",
        });
      } catch {
        return "—";
      }
    }

    function keyRow(k) {
      var revoked = k.revokedAt ? '<span class="badge badge-error">Отозван</span>' : "";
      var expires = k.expiresAt
        ? "до " + fmtDate(k.expiresAt)
        : "без срока";
      var lastUsed = k.lastUsedAt ? " · последний раз: " + fmtDate(k.lastUsedAt) : "";
      return '<div class="card">' +
        '<div class="site-card-top">' +
        '<h3><code>' + escapeHtml(k.prefix) + "…</code> " + escapeHtml(k.name || "Интеграция") + "</h3>" +
        revoked +
        "</div>" +
        '<p class="hint">' +
        "создан " + fmtDate(k.createdAt) +
        " · " + expires +
        lastUsed +
        "</p>" +
        (k.revokedAt
          ? ""
          : '<button class="btn-ghost revoke-btn" data-id="' + escapeHtml(k.id) + '">Отозвать</button>') +
        "</div>";
    }

    async function loadKeys() {
      keyList.innerHTML = "Загрузка…";
      try {
        var res = await nbFetch("/api/integrations/keys");
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok || !data.keys) {
          keyList.innerHTML = '<p class="msg site-error">Не удалось загрузить ключи: ' +
            escapeHtml((data && data.error) || res.status) + "</p>";
          return;
        }
        if (!data.keys.length) {
          keyList.innerHTML = '<div class="empty-state" style="padding:22px"><div class="es-icon">🔑</div><h3>Ключей пока нет</h3><p>Создайте первый ключ — и подключите API к своим сервисам.</p></div>';
          return;
        }
        keyList.innerHTML = data.keys.map(keyRow).join("");
        keyList.querySelectorAll(".revoke-btn").forEach(function (btn) {
          btn.addEventListener("click", async function () {
            if (!confirm("Отозвать ключ? Он перестанет работать сразу.")) return;
            btn.disabled = true;
            try {
              var r = await nbFetch("/api/integrations/keys/" + encodeURIComponent(btn.dataset.id) + "/revoke", {
                method: "POST",
              });
              var d = await r.json().catch(function () { return {}; });
              if (!r.ok) {
                showMsg((d && d.error) || "Не удалось отозвать ключ", true);
                btn.disabled = false;
                return;
              }
              showMsg("Ключ отозван.", false);
              loadKeys();
            } catch (e) {
              showMsg("Ошибка сети при отзыве ключа", true);
              btn.disabled = false;
            }
          });
        });
      } catch (e) {
        keyList.innerHTML = '<p class="msg site-error">Ошибка сети при загрузке ключей</p>';
      }
    }

    keyForm.addEventListener("submit", async function (evt) {
      evt.preventDefault();
      showMsg("", false);
      var name = keyForm.querySelector("[name=name]").value.trim();
      var daysRaw = keyForm.querySelector("[name=expiresInDays]").value.trim();
      var body = {};
      if (name) body.name = name;
      if (daysRaw) {
        var days = parseInt(daysRaw, 10);
        if (!Number.isFinite(days) || days < 1 || days > 365) {
          showMsg("Срок жизни — число от 1 до 365 дней", true);
          return;
        }
        body.expiresInDays = days;
      }
      try {
        var res = await nbFetch("/api/integrations/keys", {
          method: "POST",
          body: JSON.stringify(body),
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok || !data.secret) {
          showMsg((data && data.error) || "Не удалось создать ключ", true);
          return;
        }
        newKeyValue.textContent = data.secret;
        newKey.hidden = false;
        keyForm.reset();
        loadKeys();
      } catch (e) {
        showMsg("Ошибка сети при создании ключа", true);
      }
    });

    newKeyClose.addEventListener("click", function () {
      newKey.hidden = true;
      newKeyValue.textContent = "";
    });

    loadKeys();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
