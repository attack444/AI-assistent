// GitHub на странице «Интеграции»: статус, PAT/OAuth, выбор проекта и
// сохранение кода в репозиторий. Без деплоя и публикации.
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const card = $("githubCard");
  if (!card) return;

  const badge = $("githubBadge");
  const msg = $("githubMsg");
  const loading = $("githubLoading");
  const disconnected = $("githubDisconnected");
  const connected = $("githubConnected");
  const oauthWrap = $("githubOauthWrap");
  const oauthBtn = $("githubOauthBtn");
  const tokenForm = $("githubTokenForm");
  const tokenInput = $("githubToken");
  const loginEl = $("githubLogin");
  const disconnectBtn = $("githubDisconnect");
  const projectSel = $("githubProject");
  const repoSel = $("githubRepo");
  const newRepoWrap = $("githubNewRepoWrap");
  const newRepoInput = $("githubNewRepo");
  const pushBtn = $("githubPushBtn");
  const pushResult = $("githubPushResult");

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[ch]));

  const showMsg = (text, isError) => {
    if (!msg) return;
    msg.textContent = text || "";
    msg.hidden = !text;
    msg.className = "msg " + (isError ? "site-error" : "msg-ok");
  };

  const setBadge = (text, ok) => {
    if (!badge) return;
    badge.textContent = text;
    badge.className = "badge " + (ok ? "badge-success" : "");
  };

  async function api(path, options) {
    const res = await nbFetch("/api" + path, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Ошибка запроса");
    return data;
  }

  function showConnected(on, login) {
    loading.hidden = true;
    disconnected.hidden = !!on;
    connected.hidden = !on;
    if (on) {
      loginEl.textContent = login || "GitHub";
      setBadge("подключён", true);
    } else {
      setBadge("не подключён", false);
    }
  }

  async function loadStatus() {
    loading.hidden = false;
    loading.textContent = "Проверяю подключение…";
    try {
      const status = await api("/github/status");
      if (status.connected) {
        showConnected(true, status.login);
        await Promise.all([loadProjects(), loadRepos()]);
      } else {
        showConnected(false);
        if (status.configured) oauthWrap.hidden = false;
      }
    } catch (e) {
      loading.textContent = e.message;
      showMsg(e.message, true);
    }
  }

  async function loadProjects() {
    try {
      const data = await api("/projects");
      const items = Array.isArray(data.projects) ? data.projects : [];
      projectSel.innerHTML = items.length
        ? items.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")
        : '<option value="">Нет проектов</option>';
      pushBtn.disabled = !items.length;
    } catch (e) {
      projectSel.innerHTML = `<option value="">${esc(e.message)}</option>`;
      pushBtn.disabled = true;
    }
  }

  async function loadRepos() {
    repoSel.innerHTML = '<option value="">Загрузка…</option>';
    try {
      const data = await api("/github/repos");
      const items = Array.isArray(data.repos) ? data.repos : [];
      repoSel.innerHTML =
        '<option value="__new__">Создать новый репозиторий</option>' +
        items.map((r) => `<option value="${esc(r.full_name)}">${esc(r.full_name)}${r.private ? " · private" : ""}</option>`).join("");
      syncNewRepo();
    } catch (e) {
      repoSel.innerHTML = `<option value="__new__">${esc(e.message)}</option>`;
      syncNewRepo();
    }
  }

  function syncNewRepo() {
    const isNew = !repoSel.value || repoSel.value === "__new__";
    if (newRepoWrap) newRepoWrap.hidden = !isNew;
  }

  async function push() {
    const projectId = projectSel.value;
    if (!projectId) return showMsg("Выберите проект.", true);
    const isNew = !repoSel.value || repoSel.value === "__new__";
    if (isNew && !newRepoInput.value.trim()) return showMsg("Укажите имя нового репозитория.", true);
    pushBtn.disabled = true;
    pushBtn.textContent = "Сохраняю…";
    pushResult.innerHTML = "";
    try {
      const body = { projectId };
      if (isNew) body.repoName = newRepoInput.value.trim();
      else body.repo = repoSel.value;
      const data = await api("/github/push", {
        method: "POST",
        body: JSON.stringify(body),
      });
      pushResult.innerHTML = `Готово: ${data.pushed || 0} файл(ов) в <a href="${esc(data.html_url)}" target="_blank" rel="noopener">${esc(data.repo)}</a>.`;
      showMsg("Код сохранён в GitHub.", false);
    } catch (e) {
      showMsg(e.message, true);
    } finally {
      pushBtn.disabled = false;
      pushBtn.textContent = "Сохранить в GitHub";
    }
  }

  oauthBtn?.addEventListener("click", async () => {
    try {
      const data = await api("/github/auth-url");
      if (!data.url) throw new Error("Не удалось получить ссылку GitHub");
      window.location.href = data.url;
    } catch (e) {
      showMsg(e.message, true);
    }
  });

  tokenForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const token = tokenInput.value.trim();
    if (!token) return;
    showMsg("", false);
    try {
      await api("/github/token", {
        method: "POST",
        body: JSON.stringify({ token }),
      });
      tokenInput.value = "";
      await loadStatus();
    } catch (err) {
      showMsg(err.message, true);
    }
  });

  disconnectBtn?.addEventListener("click", async () => {
    if (!window.confirm("Отключить GitHub? Сохранённый токен будет удалён.")) return;
    try {
      await api("/github/disconnect", { method: "POST", body: "{}" });
      showConnected(false);
      oauthWrap.hidden = false;
      showMsg("GitHub отключён.", false);
    } catch (e) {
      showMsg(e.message, true);
    }
  });

  repoSel?.addEventListener("change", syncNewRepo);
  pushBtn?.addEventListener("click", push);

  const params = new URLSearchParams(window.location.search);
  if (params.get("github") === "connected") showMsg("GitHub подключён.", false);
  if (params.get("github") === "error") showMsg("Не удалось подключить GitHub. Попробуйте снова.", true);

  function boot() { loadStatus(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
