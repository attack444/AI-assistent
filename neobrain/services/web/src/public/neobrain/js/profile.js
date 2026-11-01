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
    const resolved = value === "auto" ? "" : "nb-" + value;
    if (resolved) document.documentElement.setAttribute("data-theme", resolved);
    else document.documentElement.removeAttribute("data-theme");
    setCookie("nb_theme_neobrain", value);
    document.querySelectorAll("#themeSwitch .theme-dot").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.value === value)));
  }

  function initTabs() {
    const tabs = Array.from(document.querySelectorAll("[data-profile-tab]"));
    const sections = { main: $("profileMain"), security: $("profileSecurity"), notifications: $("profileNotifications") };
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        tabs.forEach((t) => { t.classList.toggle("is-active", t === tab); t.setAttribute("aria-selected", String(t === tab)); });
        const target = sections[tab.dataset.profileTab];
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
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
    if (name.length < 2) { msg($("pfSaveMsg"), "Имя — минимум 2 символа", false); nameEl?.focus(); return; }
    if (btn) { btn.disabled = true; btn.textContent = "Сохраняю…"; }
    try {
      const res = await nbFetch("/api/auth/profile", { method: "PUT", body: JSON.stringify({ displayName: name }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Не удалось сохранить");
      try {
        localStorage.setItem("nb_workspace_name", ($("pfWorkspace") || {}).value || "");
        localStorage.setItem("nb_profile_phone", ($("pfPhone") || {}).value || "");
        localStorage.setItem("nb_notify_tasks", $("pfNotifyTasks")?.checked ? "1" : "0");
        localStorage.setItem("nb_notify_news", $("pfNotifyNews")?.checked ? "1" : "0");
      } catch (e) {}
      const asideName = $("pfAsideName");
      if (asideName) asideName.textContent = name;
      document.querySelectorAll(".app-user-name").forEach((el) => { el.textContent = name; });
      msg($("pfSaveMsg"), "Изменения сохранены", true);
    } catch (e) {
      msg($("pfSaveMsg"), e.message || String(e), false);
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="m5 12 4 4L19 6"/></svg> Сохранить изменения'; }
    }
  }

  function initPrefs() {
    try {
      const w = localStorage.getItem("nb_workspace_name"); if (w && $("pfWorkspace")) $("pfWorkspace").value = w;
      const p = localStorage.getItem("nb_profile_phone"); if (p && $("pfPhone")) $("pfPhone").value = p;
      if (localStorage.getItem("nb_notify_tasks") === "0" && $("pfNotifyTasks")) $("pfNotifyTasks").checked = false;
      if (localStorage.getItem("nb_notify_news") === "1" && $("pfNotifyNews")) $("pfNotifyNews").checked = true;
    } catch (e) {}
    const theme = $("pfTheme");
    if (theme) {
      const cur = readCookie("nb_theme_neobrain") || "auto";
      theme.value = cur;
      theme.addEventListener("change", () => applyTheme(theme.value));
    }
    $("pfNotifyTasks")?.addEventListener("change", () => { try { localStorage.setItem("nb_notify_tasks", $("pfNotifyTasks").checked ? "1" : "0"); } catch (e) {} });
    $("pfNotifyNews")?.addEventListener("change", () => { try { localStorage.setItem("nb_notify_news", $("pfNotifyNews").checked ? "1" : "0"); } catch (e) {} });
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

  function init2fa() {
    const modal = $("pf2faModal");
    $("pf2faBtn")?.addEventListener("click", () => { if (modal) modal.hidden = false; });
    $("pf2faClose")?.addEventListener("click", () => { if (modal) modal.hidden = true; });
    modal?.addEventListener("click", (e) => { if (e.target === modal) modal.hidden = true; });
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
    init2fa();
    initLogout();
    initModel();
    initExtras();
    $("pfSaveAll")?.addEventListener("click", saveAll);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
