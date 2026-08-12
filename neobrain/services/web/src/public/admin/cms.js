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

// --- Создать игру ---
document.getElementById("gameForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const msg = document.getElementById("gameMsg");
  try {
    const coverUpload = await uploadFile(f.coverFile, msg);
    const playUpload = await uploadFile(f.playFile, msg);
    const body = {
      slug: f.slug.value.trim(),
      title: f.title.value.trim(),
      tagline: f.tagline.value || undefined,
      coverUrl: coverUpload || f.coverUrl.value || undefined,
      playUrl: playUpload || f.playUrl.value || undefined,
      accent: f.accent.value || undefined,
      status: f.status.value,
      featured: f.featured.checked,
      description: f.description.value || undefined,
    };
    const res = await nbFetch("/api/admin/games", { method: "POST", body: JSON.stringify(body) });
    const d = await res.json();
    msg.textContent = res.ok ? "Игра создана ✓" : (d.error || JSON.stringify(d.details));
    if (res.ok) f.reset();
  } catch {
    /* сообщение об ошибке уже показал uploadFile */
  }
});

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

// --- Создать черновик релиза ---
document.getElementById("releaseForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const body = {
    gameSlug: f.gameSlug.value.trim(),
    kind: f.kind.value,
    title: f.title.value.trim(),
    version: f.version.value || undefined,
    body: f.body.value,
  };
  const res = await nbFetch("/api/admin/releases", { method: "POST", body: JSON.stringify(body) });
  const d = await res.json();
  document.getElementById("releaseMsg").textContent = res.ok ? "Черновик создан ✓" : (d.error || JSON.stringify(d.details));
  if (res.ok) { f.reset(); loadReleases(); }
});

// --- Список черновиков + публикация ---
async function loadReleases() {
  const res = await fetch("/api/admin/releases");
  const { releases } = await res.json();
  const box = document.getElementById("releaseList");
  if (!releases || releases.length === 0) { box.innerHTML = '<p class="hint">Пока нет записей.</p>'; return; }
  box.innerHTML = releases
    .map((r) => `<div class="card" style="margin-bottom:10px">
      <b>${escapeHtml(r.title)}</b> <span class="hint">[${escapeHtml(r.kind)}${r.version ? " v" + escapeHtml(r.version) : ""}] · игра ${escapeHtml(r.gameSlug)} · ${r.published ? "опубликовано" : "черновик"}</span>
      ${r.published ? "" : `<div><button class="btn-ghost" data-id="${r.id}">Опубликовать</button> <span class="msg" id="pub-${r.id}"></span></div>`}
    </div>`)
    .join("");
  box.querySelectorAll("button[data-id]").forEach((b) =>
    b.addEventListener("click", async () => {
      const res = await nbFetch(`/api/admin/releases/${b.dataset.id}/publish`, { method: "POST" });
      const d = await res.json();
      document.getElementById(`pub-${b.dataset.id}`).textContent = res.ok ? `в очереди: ${d.task_id}` : d.error;
      setTimeout(loadReleases, 1200); // обновим статус после публикации воркером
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

loadReleases();
