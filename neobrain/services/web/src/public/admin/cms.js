// Админ-CMS студии: создание игр/релизов/страниц + публикация через очередь.
// Использует nbFetch (общий помощник с CSRF из common.js).

// Загрузка файла (обложка / APK) → /api/admin/upload, возвращает /uploads/<file>.
// multipart/form-data — не через nbFetch (тот всегда шлёт JSON), но с тем же
// CSRF-заголовком, который csrfCheck читает из заголовка, а не из тела.
async function uploadFile(fileInput, msgEl) {
  if (!fileInput.files?.[0]) return null;
  const fd = new FormData();
  fd.append("file", fileInput.files[0]);
  const csrf = document.cookie.split("; ").find((c) => c.startsWith("csrf="))?.split("=")[1] || "";
  if (msgEl) msgEl.textContent = "Загружаем файл…";
  const res = await fetch("/api/admin/upload", {
    method: "POST",
    headers: { "X-CSRF-Token": csrf },
    body: fd,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (msgEl) msgEl.textContent = data.error || "Не удалось загрузить файл";
    throw new Error(data.error || "upload failed");
  }
  return data.url;
}

// --- Создать/отредактировать игру ---
// editingGameId=null -> POST /api/admin/games (создание);
// editingGameId=<id> -> POST /api/admin/games/:id (правка), slug не шлём (неизменяем).
let editingGameId = null;

function setGameEditMode(game) {
  const f = document.getElementById("gameForm");
  editingGameId = game?.id || null;
  document.getElementById("gameFormTitle").textContent = game ? `✏️ Редактирование: ${game.title}` : "➕ Новая игра";
  document.getElementById("gameSubmitBtn").textContent = game ? "Сохранить изменения" : "Создать игру";
  document.getElementById("gameCancelEditBtn").hidden = !game;
  f.slug.value = game?.slug || "";
  f.slug.disabled = !!game; // slug — часть адреса игры, менять его после публикации небезопасно (сломает ссылки)
  f.title.value = game?.title || "";
  f.tagline.value = game?.tagline || "";
  f.coverUrl.value = game?.coverUrl || "";
  f.playUrl.value = game?.playUrl || "";
  f.accent.value = game?.accent || "";
  f.status.value = game?.status || "dev";
  f.featured.checked = !!game?.featured;
  f.description.value = game?.description || "";
  if (game) f.scrollIntoView({ behavior: "smooth", block: "start" });
}
document.getElementById("gameCancelEditBtn").addEventListener("click", () => setGameEditMode(null));

document.getElementById("gameForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const msg = document.getElementById("gameMsg");
  try {
    const coverUpload = await uploadFile(f.coverFile, msg);
    const playUpload = await uploadFile(f.playFile, msg);
    const body = {
      title: f.title.value.trim(),
      tagline: f.tagline.value || undefined,
      coverUrl: coverUpload || f.coverUrl.value || undefined,
      playUrl: playUpload || f.playUrl.value || undefined,
      accent: f.accent.value || undefined,
      status: f.status.value,
      featured: f.featured.checked,
      description: f.description.value || undefined,
    };
    if (!editingGameId) body.slug = f.slug.value.trim();
    const url = editingGameId ? `/api/admin/games/${editingGameId}` : "/api/admin/games";
    const res = await nbFetch(url, { method: "POST", body: JSON.stringify(body) });
    const d = await res.json();
    msg.textContent = res.ok ? (editingGameId ? "Сохранено ✓" : "Игра создана ✓") : (d.error || JSON.stringify(d.details));
    if (res.ok) {
      f.reset();
      setGameEditMode(null);
      loadGames();
    }
  } catch {
    /* сообщение об ошибке уже показал uploadFile */
  }
});

// --- Список игр: редактирование + удаление ---
async function loadGames() {
  const res = await fetch("/api/admin/games");
  const { games } = await res.json();
  const box = document.getElementById("gameList");
  if (!games || games.length === 0) { box.innerHTML = '<p class="hint">Игр пока нет — создай выше.</p>'; return; }
  const STATUS_LABEL = { released: "вышла", soon: "скоро", dev: "в разработке" };
  box.innerHTML = games
    .map(
      (g) => `<div class="card inline" style="margin-bottom:8px" data-id="${g.id}">
        <b>${escapeHtml(g.title)}</b>
        <span class="hint">[${escapeHtml(g.slug)}] · ${STATUS_LABEL[g.status] || g.status}${g.featured ? " · ⭐ избранное" : ""}</span>
        <button class="btn-ghost edit-game-btn" data-id="${g.id}">Редактировать</button>
        <button class="btn-ghost del-game-btn" data-id="${g.id}" data-title="${escapeHtml(g.title)}">Удалить</button>
      </div>`
    )
    .join("");
  box.querySelectorAll(".edit-game-btn").forEach((b) =>
    b.addEventListener("click", () => setGameEditMode(games.find((g) => g.id === b.dataset.id)))
  );
  box.querySelectorAll(".del-game-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      if (!confirm(`Удалить игру «${b.dataset.title}»? Связанные релизы/патчи/новости останутся в базе, но перестанут открываться со страницы игры.`)) return;
      const res = await nbFetch(`/api/admin/games/${b.dataset.id}`, { method: "DELETE" });
      if (res.ok) loadGames();
      else alert("Не удалось удалить игру");
    })
  );
}

// --- Сгенерировать анонс + Telegram-пост + видео-сценарий из тезисов ---
async function copyToClipboard(text, msgEl, label) {
  try {
    await navigator.clipboard.writeText(text);
    msgEl.textContent = `${label} скопирован ✓`;
  } catch {
    msgEl.textContent = "Не удалось скопировать — выдели и скопируй вручную";
  }
}

document.getElementById("generateBtn")?.addEventListener("click", async () => {
  const f = document.getElementById("releaseForm");
  const msg = document.getElementById("generateMsg");
  const gameSlug = f.gameSlug.value.trim();
  const bullets = f.bullets.value.trim();
  if (!gameSlug) { msg.textContent = "Сначала укажи slug игры"; return; }
  if (!bullets) { msg.textContent = "Впиши хотя бы пару тезисов"; return; }
  msg.textContent = "Пишем анонс, пост для Telegram и сценарий видео…";
  const res = await nbFetch("/api/admin/releases/announcement", {
    method: "POST",
    body: JSON.stringify({ gameSlug, bullets }),
  });
  const d = await res.json();
  if (!res.ok) { msg.textContent = d.error || "Не получилось сгенерировать"; return; }
  f.body.value = d.siteText || d.text;
  document.getElementById("releaseTelegramPost").value = d.telegramPost || "";
  document.getElementById("releaseVideoScript").value = d.videoScript || "";
  document.getElementById("releaseExtraContent").hidden = false;
  msg.textContent = "Готово — проверь текст перед публикацией ✓";
});
document.getElementById("copyTelegramBtn")?.addEventListener("click", () =>
  copyToClipboard(document.getElementById("releaseTelegramPost").value, document.getElementById("generateMsg"), "Пост для Telegram")
);
document.getElementById("copyVideoBtn")?.addEventListener("click", () =>
  copyToClipboard(document.getElementById("releaseVideoScript").value, document.getElementById("generateMsg"), "Сценарий видео")
);

// --- Тот же генератор, но для новостей без привязки к игре (Studio IDE) ---
document.getElementById("ideGenerateBtn")?.addEventListener("click", async () => {
  const msg = document.getElementById("ideGenerateMsg");
  const topic = document.getElementById("ideTopic").value.trim();
  const bullets = document.getElementById("ideBullets").value.trim();
  if (!bullets) { msg.textContent = "Впиши хотя бы пару тезисов"; return; }
  msg.textContent = "Пишем анонс, пост для Telegram и сценарий видео…";
  const res = await nbFetch("/api/admin/releases/announcement", {
    method: "POST",
    body: JSON.stringify({ topic: topic || undefined, bullets }),
  });
  const d = await res.json();
  if (!res.ok) { msg.textContent = d.error || "Не получилось сгенерировать"; return; }
  document.getElementById("ideSiteText").value = d.siteText || d.text;
  document.getElementById("ideTelegramPost").value = d.telegramPost || "";
  document.getElementById("ideVideoScript").value = d.videoScript || "";
  document.getElementById("ideResultBox").hidden = false;
  msg.textContent = "Готово ✓";
});

// --- Создать/отредактировать релиз ---
// editingReleaseId=null -> POST /api/admin/releases (черновик);
// editingReleaseId=<id> -> POST /api/admin/releases/:id (правка).
let editingReleaseId = null;
let releasesCache = [];

function setReleaseEditMode(release) {
  const f = document.getElementById("releaseForm");
  editingReleaseId = release?.id || null;
  document.getElementById("releaseFormTitle").textContent = release ? `✏️ Редактирование: ${release.title}` : "📰 Релиз / патч / новость";
  document.getElementById("releaseSubmitBtn").textContent = release ? "Сохранить изменения" : "Создать черновик";
  document.getElementById("releaseCancelEditBtn").hidden = !release;
  f.gameSlug.value = release?.gameSlug || "";
  f.gameSlug.disabled = !!release; // к какой игре относится запись — не переносим между играми задним числом
  f.kind.value = release?.kind || "news";
  f.title.value = release?.title || "";
  f.version.value = release?.version || "";
  f.body.value = release?.body || "";
  document.getElementById("releaseExtraContent").hidden = true;
  if (release) f.scrollIntoView({ behavior: "smooth", block: "start" });
}
document.getElementById("releaseCancelEditBtn").addEventListener("click", () => setReleaseEditMode(null));

document.getElementById("releaseForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const body = {
    kind: f.kind.value,
    title: f.title.value.trim(),
    version: f.version.value || undefined,
    body: f.body.value,
  };
  if (!editingReleaseId) body.gameSlug = f.gameSlug.value.trim();
  const url = editingReleaseId ? `/api/admin/releases/${editingReleaseId}` : "/api/admin/releases";
  const res = await nbFetch(url, { method: "POST", body: JSON.stringify(body) });
  const d = await res.json();
  document.getElementById("releaseMsg").textContent = res.ok
    ? (editingReleaseId ? "Сохранено ✓" : "Черновик создан ✓")
    : (d.error || JSON.stringify(d.details));
  if (res.ok) { f.reset(); setReleaseEditMode(null); loadReleases(); }
});

// --- Список: публикация / снятие с публикации / правка / удаление ---
async function loadReleases() {
  const res = await fetch("/api/admin/releases");
  const { releases } = await res.json();
  releasesCache = releases || [];
  const box = document.getElementById("releaseList");
  if (!releasesCache.length) { box.innerHTML = '<p class="hint">Пока нет записей.</p>'; return; }
  box.innerHTML = releasesCache
    .map((r) => `<div class="card" style="margin-bottom:10px" data-id="${r.id}">
      <b>${escapeHtml(r.title)}</b> <span class="hint">[${escapeHtml(r.kind)}${r.version ? " v" + escapeHtml(r.version) : ""}] · игра ${escapeHtml(r.gameSlug)} · ${r.published ? "опубликовано" : "черновик"}</span>
      <div class="row" style="margin-top:6px">
        ${r.published
          ? `<button class="btn-ghost unpub-btn" data-id="${r.id}">Снять с публикации</button>`
          : `<button class="btn-ghost pub-btn" data-id="${r.id}">Опубликовать</button>`}
        <button class="btn-ghost edit-release-btn" data-id="${r.id}">Редактировать</button>
        <button class="btn-ghost del-release-btn" data-id="${r.id}" data-title="${escapeHtml(r.title)}">Удалить</button>
        <span class="msg" id="pub-${r.id}"></span>
      </div>
    </div>`)
    .join("");
  box.querySelectorAll(".pub-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      const res = await nbFetch(`/api/admin/releases/${b.dataset.id}/publish`, { method: "POST" });
      const d = await res.json();
      document.getElementById(`pub-${b.dataset.id}`).textContent = res.ok ? `в очереди: ${d.task_id}` : d.error;
      setTimeout(loadReleases, 1200); // обновим статус после публикации воркером
    })
  );
  box.querySelectorAll(".unpub-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      const res = await nbFetch(`/api/admin/releases/${b.dataset.id}`, { method: "POST", body: JSON.stringify({ published: false }) });
      document.getElementById(`pub-${b.dataset.id}`).textContent = res.ok ? "снято с публикации ✓" : "ошибка";
      if (res.ok) loadReleases();
    })
  );
  box.querySelectorAll(".edit-release-btn").forEach((b) =>
    b.addEventListener("click", () => setReleaseEditMode(releasesCache.find((r) => r.id === b.dataset.id)))
  );
  box.querySelectorAll(".del-release-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      if (!confirm(`Удалить запись «${b.dataset.title}»? Это нельзя отменить.`)) return;
      const res = await nbFetch(`/api/admin/releases/${b.dataset.id}`, { method: "DELETE" });
      if (res.ok) loadReleases();
      else alert("Не удалось удалить запись");
    })
  );
}

// --- Сохранить страницу «О студии» ---
document.getElementById("pageForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const res = await nbFetch("/api/admin/pages", {
    method: "POST",
    body: JSON.stringify({ site: "games", slug: "about", title: f.title.value, html: f.html.value }),
  });
  const d = await res.json();
  document.getElementById("pageMsg").textContent = res.ok ? "Страница сохранена ✓" : (d.error || JSON.stringify(d.details));
});

loadGames();
loadReleases();
