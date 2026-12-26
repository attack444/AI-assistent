// Личный профиль (Figma v2). Данные/тема/безопасность; бэкенд 2FA и аватара — позже.
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const msg = (el, text, ok) => {
    if (!el) return;
    el.textContent = text || "";
    el.style.color = ok ? "var(--nb-success, #34d399)" : "var(--nb-danger, #f87171)";
    if (text) setTimeout(() => { if (el.textContent === text) el.textContent = ""; }, 5000);
  };

  function readCookie(name) {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : "";
  }
  function setCookie(name, value) {
    document.cookie = name + "=" + encodeURIComponent(value) + "; path=/; max-age=31536000; SameSite=Lax";
  }
  function applyTheme(value) {
    const chosen = value === "light" || value === "dark" ? value : "auto";
    let resolved = chosen;
    if (chosen === "auto") {
      const h = new Date().getHours();
      resolved = (h >= 7 && h < 20) ? "light" : "dark";
    }
    const attr = resolved === "light" ? "nb-light" : "nb-dark";
    document.documentElement.setAttribute("data-theme", attr);
    setCookie("nb_theme_neobrain", chosen);
    document.querySelectorAll("#themeSwitch .theme-dot").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.value === chosen)));
    window.dispatchEvent(new CustomEvent("nb-theme-change", { detail: { site: "neobrain", theme: attr } }));
  }

  function initTabs() {
    const tabs = Array.from(document.querySelectorAll("[data-profile-tab]"));
    const sections = { main: $("profileMain"), security: $("profileSecurity"), notifications: $("profileNotifications") };

    function showTab(name, animate) {
      const active = sections[name] ? name : "main";
      tabs.forEach((t) => {
        const isActive = t.dataset.profileTab === active;
        t.classList.toggle("is-active", isActive);
        t.setAttribute("aria-selected", String(isActive));
      });
      Object.keys(sections).forEach((key) => {
        const section = sections[key];
        if (!section) return;
        const isActive = key === active;
        section.hidden = !isActive;
        section.classList.remove("nb-tab-enter");
        if (isActive && animate) {
          // Перезапускаем локальную анимацию, не трогая app-v2.css.
          void section.offsetWidth;
          section.classList.add("nb-tab-enter");
        }
      });
    }

    tabs.forEach((tab) => {
      tab.addEventListener("click", () => showTab(tab.dataset.profileTab, true));
      tab.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const idx = tabs.indexOf(tab);
        const next = tabs[(idx + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
        next.focus();
        showTab(next.dataset.profileTab, true);
      });
    });
    showTab("main", false);
  }

  function initAvatar() {
    const input = $("pfAvatarInput");
    const btn = $("pfAvatarBtn");
    const preview = $("pfAvatarPreview");
    const aside = $("pfAsideAvatar");
    if (!input || !btn) return;
    btn.addEventListener("click", () => input.click());
    input.addEventListener("change", () => {
      const file = input.files && input.files[0];
      if (!file) return;
      if (!/^image\/(jpeg|png)$/.test(file.type)) { msg($("pfSaveMsg"), "Нужен JPG или PNG", false); return; }
      const reader = new FileReader();
      reader.onload = () => {
        const url = String(reader.result || "");
        if (preview) { preview.textContent = ""; preview.style.backgroundImage = "url(" + JSON.stringify(url) + ")"; preview.style.backgroundSize = "cover"; preview.style.backgroundPosition = "center"; }
        if (aside) { aside.textContent = ""; aside.style.backgroundImage = "url(" + JSON.stringify(url) + ")"; aside.style.backgroundSize = "cover"; aside.style.backgroundPosition = "center"; }
      };
      reader.readAsDataURL(file);
    });
  }

  async function saveAll() {
    const btn = $("pfSaveAll");
    const nameEl = $("pfDisplayName");
    const name = nameEl ? nameEl.value.trim() : "";
    const workspace = $("pfWorkspace") ? $("pfWorkspace").value.trim() : "Моё пространство";
    if (name.length < 2) { msg($("pfSaveMsg"), "Имя — минимум 2 символа", false); nameEl?.focus(); return; }
    if (btn) { btn.disabled = true; btn.textContent = "Сохраняю…"; }
    try {
      const res = await nbFetch("/api/auth/profile", {
        method: "PUT",
        body: JSON.stringify({
          displayName: name,
          workspaceName: workspace || "Моё пространство",
          notifyTaskResults: !!$("pfNotifyTasks")?.checked,
          notifyNews: !!$("pfNotifyNews")?.checked,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Не удалось сохранить");
      const asideName = $("pfAsideName");
      if (asideName) asideName.textContent = name;
      const asideWs = $("pfAsideWorkspace");
      if (asideWs) asideWs.textContent = d.user?.workspaceName || workspace || "Моё пространство";
      document.querySelectorAll(".app-user-name").forEach((el) => { el.textContent = name; });
      document.querySelectorAll(".app-ws-name").forEach((el) => { el.textContent = d.user?.workspaceName || workspace || "Моё пространство"; });
      msg($("pfSaveMsg"), "Изменения сохранены", true);
    } catch (e) {
      msg($("pfSaveMsg"), e.message || String(e), false);
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="m5 12 4 4L19 6"/></svg> Сохранить изменения'; }
    }
  }

  function initPrefs() {
    const theme = $("pfTheme");
    if (theme) {
      const cur = readCookie("nb_theme_neobrain") || "dark";
      theme.value = cur;
      theme.addEventListener("change", () => applyTheme(theme.value));
    }
  }

  function initPassword() {
    const modal = $("pfPwdModal");
    $("pfOpenPwd")?.addEventListener("click", () => { if (modal) modal.hidden = false; });
    $("pfPwdClose")?.addEventListener("click", () => { if (modal) modal.hidden = true; });
    modal?.addEventListener("click", (e) => { if (e.target === modal) modal.hidden = true; });
    $("pfPwdSubmit")?.addEventListener("click", async () => {
      const btn = $("pfPwdSubmit");
      const current = $("pfPwdCurrent").value;
      const next = $("pfPwdNew").value;
      const confirm = $("pfPwdConfirm").value;
      if (next !== confirm) return msg($("pfPwdMsg"), "Пароли не совпадают", false);
      if (next.length < 6) return msg($("pfPwdMsg"), "Минимум 6 символов", false);
      btn.disabled = true; btn.textContent = "Меняю…";
      try {
        const res = await nbFetch("/api/auth/change-password", { method: "POST", body: JSON.stringify({ currentPassword: current, newPassword: next }) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Ошибка");
        msg($("pfPwdMsg"), "Пароль изменён", true);
        setTimeout(() => { if (modal) modal.hidden = true; }, 1200);
      } catch (e) { msg($("pfPwdMsg"), e.message || String(e), false); }
      finally { btn.disabled = false; btn.textContent = "Сменить пароль"; }
    });
  }

  function initEmail() {
    const modal = $("pfEmailModal");
    $("pfOpenEmail")?.addEventListener("click", () => { if (modal) modal.hidden = false; });
    $("pfEmailClose")?.addEventListener("click", () => { if (modal) modal.hidden = true; });
    modal?.addEventListener("click", (e) => { if (e.target === modal) modal.hidden = true; });
    $("pfEmailSubmit")?.addEventListener("click", async () => {
      const btn = $("pfEmailSubmit");
      const newEmail = $("pfEmailNew").value.trim().toLowerCase();
      const password = $("pfEmailPwd").value;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newEmail)) return msg($("pfEmailMsg"), "Введите корректный email", false);
      if (!password) return msg($("pfEmailMsg"), "Введите текущий пароль", false);
      btn.disabled = true; btn.textContent = "Сохраняю…";
      try {
        const res = await nbFetch("/api/auth/email", { method: "POST", body: JSON.stringify({ newEmail, password }) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Ошибка");
        const field = $("pfEmail");
        if (field) field.value = newEmail;
        msg($("pfEmailMsg"), "Email изменён", true);
        $("pfEmailNew").value = ""; $("pfEmailPwd").value = "";
        setTimeout(() => { if (modal) modal.hidden = true; }, 1200);
      } catch (e) { msg($("pfEmailMsg"), e.message || String(e), false); }
      finally { btn.disabled = false; btn.textContent = "Сохранить email"; }
    });
  }

  function initDeleteAccount() {
    const modal = $("pfDeleteModal");
    $("pfOpenDelete")?.addEventListener("click", () => { if (modal) modal.hidden = false; });
    $("pfDeleteClose")?.addEventListener("click", () => { if (modal) modal.hidden = true; });
    modal?.addEventListener("click", (e) => { if (e.target === modal) modal.hidden = true; });
    $("pfDeleteSubmit")?.addEventListener("click", async () => {
      const btn = $("pfDeleteSubmit");
      const password = $("pfDeletePwd").value;
      if (!password) return msg($("pfDeleteMsg"), "Введите текущий пароль", false);
      if (!confirm("Точно удалить аккаунт? Проекты, файлы, история и баланс будут потеряны безвозвратно.")) return;
      btn.disabled = true; btn.textContent = "Удаляю…";
      try {
        const res = await nbFetch("/api/auth/account", { method: "DELETE", body: JSON.stringify({ password }) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Ошибка");
        location.href = "/neobrain/login";
      } catch (e) { msg($("pfDeleteMsg"), e.message || String(e), false); }
      finally { btn.disabled = false; btn.textContent = "Удалить аккаунт навсегда"; }
    });
  }

  function init2fa() {
    const modal = $("pf2faModal");
    const setup = $("pf2faSetup");
    const disable = $("pf2faDisable");
    const secretBox = $("pf2faSecretBox");
    const recovery = $("pf2faRecovery");
    const msgEl = $("pf2faMsg");
    let secret = "";

    function b64ToBuf(v) {
      const s = String(v || "").replace(/-/g, "+").replace(/_/g, "/");
      const pad = s + "=".repeat((4 - (s.length % 4)) % 4);
      const bin = atob(pad);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out.buffer;
    }
    function bufToB64(buf) {
      const bytes = new Uint8Array(buf);
      let s = "";
      for (const b of bytes) s += String.fromCharCode(b);
      return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    }
    function credJSON(cred) {
      if (typeof cred.toJSON === "function") return cred.toJSON();
      const r = cred.response;
      return {
        id: cred.id,
        rawId: bufToB64(cred.rawId),
        type: cred.type,
        clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
        response: {
          clientDataJSON: bufToB64(r.clientDataJSON),
          attestationObject: r.attestationObject ? bufToB64(r.attestationObject) : undefined,
          authenticatorData: r.authenticatorData ? bufToB64(r.authenticatorData) : undefined,
          signature: r.signature ? bufToB64(r.signature) : undefined,
          userHandle: r.userHandle ? bufToB64(r.userHandle) : undefined,
          transports: r.getTransports ? r.getTransports() : undefined,
        },
      };
    }

    async function loadKeys() {
      const box = $("pf2faKeys");
      if (!box) return;
      try {
        const res = await nbFetch("/api/auth/webauthn/credentials");
        const data = await res.json();
        box.innerHTML = "";
        const list = data.credentials || [];
        if (!list.length) {
          box.textContent = "Пока нет ключей — можно добавить Face ID/Touch ID или YubiKey.";
          return;
        }
        list.forEach((c) => {
          const row = document.createElement("div");
          row.style.cssText = "display:flex;justify-content:space-between;gap:8px;align-items:center;margin:4px 0";
          const name = document.createElement("span");
          name.textContent = `${c.deviceName || "Ключ"} · ${new Date(c.createdAt).toLocaleDateString("ru-RU")}`;
          const del = document.createElement("button");
          del.type = "button";
          del.className = "nb-btn nb-btn--ghost nb-btn--sm";
          del.textContent = "Удалить";
          del.addEventListener("click", async () => {
            if (!confirm("Удалить этот ключ?")) return;
            del.disabled = true;
            del.textContent = "Удаляю…";
            try {
              const res = await nbFetch(`/api/auth/webauthn/credentials/${encodeURIComponent(c.id)}`, { method: "DELETE" });
              const d = await res.json().catch(() => ({}));
              if (!res.ok) throw new Error(d.error || "Не удалось удалить ключ");
              loadKeys();
            } catch (e) {
              const el = document.getElementById("pf2faMsg");
              if (el) el.textContent = e.message || "Не удалось удалить ключ";
              del.disabled = false;
              del.textContent = "Удалить";
            }
          });
          row.appendChild(name);
          row.appendChild(del);
          box.appendChild(row);
        });
      } catch (e) {
        box.textContent = "Не удалось загрузить ключи";
      }
    }

    async function addKey() {
      const btn = $("pf2faAddKey");
      if (!window.PublicKeyCredential || !navigator.credentials) {
        return msg(msgEl, "Браузер не поддерживает ключи/биометрию", false);
      }
      if (btn) btn.disabled = true;
      try {
        const res = await nbFetch("/api/auth/webauthn/register/options", { method: "POST" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Не удалось начать добавление ключа");
        const options = data.options;
        options.challenge = b64ToBuf(options.challenge);
        if (options.user && options.user.id) options.user.id = b64ToBuf(options.user.id);
        (options.excludeCredentials || []).forEach((c) => { c.id = b64ToBuf(c.id); });
        const cred = await navigator.credentials.create({ publicKey: options });
        const deviceName = prompt("Название ключа (например, YubiKey или Face ID)", "Ключ или биометрия") || "Ключ";
        const verify = await nbFetch("/api/auth/webauthn/register/verify", {
          method: "POST",
          body: JSON.stringify({ response: credJSON(cred), deviceName }),
        });
        const out = await verify.json().catch(() => ({}));
        if (!verify.ok) throw new Error(out.error || "Ключ не подтверждён");
        msg(msgEl, "Ключ добавлен", true);
        loadKeys();
      } catch (e) {
        msg(msgEl, e.message || "Не удалось добавить ключ", false);
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    function open() {
      if (!modal) return;
      modal.hidden = false;
      if (recovery) recovery.hidden = true;
      if (msgEl) msgEl.textContent = "";
      if (disable && !disable.hidden) loadKeys();
    }
    function close() {
      if (modal) modal.hidden = true;
    }

    $("pf2faBtn")?.addEventListener("click", open);
    $("pf2faClose")?.addEventListener("click", close);
    $("pf2faAddKey")?.addEventListener("click", addKey);
    modal?.addEventListener("click", (e) => { if (e.target === modal) close(); });

    $("pf2faStart")?.addEventListener("click", async () => {
      const btn = $("pf2faStart");
      const password = $("pf2faPassword")?.value || "";
      if (!password) return msg(msgEl, "Введите пароль", false);
      if (btn) btn.disabled = true;
      try {
        const res = await nbFetch("/api/auth/2fa/setup", { method: "POST", body: JSON.stringify({ password }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Не удалось начать настройку");
        secret = data.secret || "";
        if ($("pf2faSecret")) $("pf2faSecret").textContent = secret;
        if ($("pf2faUri")) $("pf2faUri").href = data.otpauth || "#";
        if (secretBox) secretBox.hidden = false;
        msg(msgEl, "Секрет создан. Введите код из приложения.", true);
      } catch (e) {
        msg(msgEl, e.message || String(e), false);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("pf2faEnable")?.addEventListener("click", async () => {
      const btn = $("pf2faEnable");
      const code = $("pf2faCode")?.value || "";
      if (!code) return msg(msgEl, "Введите код", false);
      if (btn) btn.disabled = true;
      try {
        const res = await nbFetch("/api/auth/2fa/enable", { method: "POST", body: JSON.stringify({ code }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Не удалось включить 2FA");
        if (setup) setup.hidden = true;
        if (disable) disable.hidden = false;
        if (recovery) recovery.hidden = false;
        if ($("pf2faRecoveryList")) $("pf2faRecoveryList").textContent = (data.recoveryCodes || []).join("\n");
        msg(msgEl, "2FA включена. Сохраните резервные коды.", true);
      } catch (e) {
        msg(msgEl, e.message || String(e), false);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("pf2faDisableBtn")?.addEventListener("click", async () => {
      const btn = $("pf2faDisableBtn");
      const password = $("pf2faDisablePwd")?.value || "";
      const code = $("pf2faDisableCode")?.value || "";
      if (!password || !code) return msg(msgEl, "Введите пароль и код", false);
      if (btn) btn.disabled = true;
      try {
        const res = await nbFetch("/api/auth/2fa/disable", { method: "POST", body: JSON.stringify({ password, code }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Не удалось отключить 2FA");
        msg(msgEl, "2FA отключена", true);
        setTimeout(() => location.reload(), 600);
      } catch (e) {
        msg(msgEl, e.message || String(e), false);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("pf2faRecoveryDone")?.addEventListener("click", () => location.reload());
  }

  function initLogout() {
    async function doLogout() {
      try { await nbFetch("/api/auth/logout", { method: "POST" }); } catch (e) {}
      window.location.href = "/neobrain/login";
    }
    $("pfLogout")?.addEventListener("click", doLogout);
    $("pfLogoutAll")?.addEventListener("click", async () => {
      if (!confirm("Завершить все остальные сессии?")) return;
      try {
        const res = await nbFetch("/api/auth/logout-all", { method: "POST" });
        if (!res.ok) throw new Error("Не удалось завершить сессии");
        msg($("pfSaveMsg"), "Остальные сессии завершены", true);
      } catch (e) { msg($("pfSaveMsg"), e.message || String(e), false); }
    });
  }

  function initModel() {
    const t = $("pfTemp");
    const tv = $("pfTempVal");
    if (t && tv) t.addEventListener("input", () => { tv.textContent = t.value; });
    $("pfSaveModel")?.addEventListener("click", async () => {
      const btn = $("pfSaveModel");
      btn.disabled = true; btn.textContent = "Сохраняю…";
      try {
        const res = await nbFetch("/api/agent/settings", { method: "PUT", body: JSON.stringify({ model: $("pfModel").value, temperature: Number(t.value) }) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Ошибка");
        msg($("pfModelMsg"), "Модель сохранена", true);
      } catch (e) { msg($("pfModelMsg"), e.message || String(e), false); }
      finally { btn.disabled = false; btn.textContent = "Сохранить модель"; }
    });
  }

  function initExtras() {
    $("pfCopyRef")?.addEventListener("click", async () => {
      const link = $("pfRefLink");
      if (!link) return;
      try { await navigator.clipboard.writeText(link.value); msg($("pfCopyMsg"), "Ссылка скопирована", true); }
      catch (e) { link.select(); document.execCommand("copy"); msg($("pfCopyMsg"), "Ссылка скопирована", true); }
    });
    $("pfExport")?.addEventListener("click", async () => {
      try {
        const res = await fetch("/api/profile/export", { credentials: "same-origin" });
        if (!res.ok) throw new Error("Ошибка экспорта");
        const data = await res.json();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = "neobrain-data-" + new Date().toISOString().slice(0, 10) + ".json"; a.click();
        URL.revokeObjectURL(url);
        msg($("pfExportMsg"), "Файл скачан", true);
      } catch (e) { msg($("pfExportMsg"), e.message || String(e), false); }
    });
  }

  function init() {
    initTabs();
    initAvatar();
    initPrefs();
    initPassword();
    initEmail();
    initDeleteAccount();
    init2fa();
    initLogout();
    initModel();
    initExtras();
    $("pfSaveAll")?.addEventListener("click", saveAll);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
