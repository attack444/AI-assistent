// Список проектов + создание + кнопка деплоя.
// Деплой реальный (см. services/worker): git clone готовой статики → /p/<id>/.
// Пока status="deploying" — опрашиваем список раз в 2 сек, чтобы обновить карточку.
let pollTimer = null;

function statusLabel(p) {
  if (p.status === "deploying") return "⏳ Деплой идёт…";
  if (p.status === "live") return `✅ Опубликован: <a href="${escapeHtml(p.deployUrl)}" target="_blank" rel="noopener">${escapeHtml(p.deployUrl)}</a>`;
  if (p.status === "error") return `❌ Ошибка: ${escapeHtml(p.lastError || "неизвестная ошибка")}`;
  return "Ещё не деплоился";
}

async function loadProjects() {
  const res = await fetch("/api/projects");
  const { projects } = await res.json();
  const box = document.getElementById("projectList");
  if (!projects || projects.length === 0) {
    box.innerHTML = '<p class="hint">Проектов пока нет — добавь первый выше.</p>';
    stopPolling();
    return;
  }
  box.innerHTML = projects
    .map(
      (p) => `<div class="card">
        <h3>${escapeHtml(p.name)}</h3>
        <p class="hint">${escapeHtml(p.repoUrl || "без репозитория")} · ${escapeHtml(p.domain || "без домена")}</p>
        <p class="msg">${statusLabel(p)}</p>
        <div class="stack" style="flex-direction:row;gap:8px;flex-wrap:wrap">
          <button class="btn-ghost deploy-btn" data-id="${p.id}" ${p.status === "deploying" ? "disabled" : ""}>
            ${p.status === "live" ? "Передеплоить" : "Деплой"}
          </button>
          <button class="btn-ghost zip-btn" data-id="${p.id}" ${p.status === "deploying" ? "disabled" : ""}>
            📦 Загрузить ZIP
          </button>
          ${
            p.status === "live" && p.deployUrl
              ? `<button class="btn-ghost share-btn" data-url="${escapeHtml(p.deployUrl)}">🔗 Поделиться</button>`
              : ""
          }
        </div>
      </div>`
    )
    .join("");
  box.querySelectorAll(".deploy-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      b.disabled = true;
      const res = await nbFetch(`/api/projects/${b.dataset.id}/deploy`, { method: "POST" });
      const d = await res.json();
      if (!res.ok) {
        alert(d.error || "не удалось поставить деплой в очередь");
        b.disabled = false;
        return;
      }
      loadProjects();
      startPolling();
    })
  );
  box.querySelectorAll(".zip-btn").forEach((b) =>
    b.addEventListener("click", () => {
      document.getElementById("zipInput").dataset.projectId = b.dataset.id;
      document.getElementById("zipInput").click();
    })
  );
  box.querySelectorAll(".share-btn").forEach((b) =>
    b.addEventListener("click", () => openShareModal(b.dataset.url))
  );
  // Пока есть проекты в статусе "deploying" — продолжаем опрос.
  if (projects.some((p) => p.status === "deploying")) startPolling();
  else stopPolling();
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(loadProjects, 2000);
}
function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

// --- Модалка "Поделиться" (реальная рабочая ссылка опубликованного сайта) ---
function openShareModal(deployUrl) {
  const fullUrl = new URL(deployUrl, window.location.origin).toString();
  const modal = document.getElementById("shareModal");
  const input = document.getElementById("shareLinkInput");
  document.getElementById("shareCopyMsg").textContent = "";
  input.value = fullUrl;
  modal.hidden = false;
  input.select();
}
document.getElementById("shareCloseBtn")?.addEventListener("click", () => {
  document.getElementById("shareModal").hidden = true;
});
document.getElementById("shareModal")?.addEventListener("click", (e) => {
  if (e.target.id === "shareModal") document.getElementById("shareModal").hidden = true;
});
document.getElementById("shareCopyBtn")?.addEventListener("click", async () => {
  const input = document.getElementById("shareLinkInput");
  const msg = document.getElementById("shareCopyMsg");
  try {
    await navigator.clipboard.writeText(input.value);
    msg.textContent = "Скопировано ✓";
  } catch {
    input.select();
    document.execCommand("copy");
    msg.textContent = "Скопировано ✓";
  }
});

// Загрузка ZIP: FormData, поэтому НЕ используем nbFetch (он принудительно
// ставит Content-Type: application/json) — Content-Type с boundary браузер
// подставит сам. CSRF-заголовок добавляем вручную, как это делает nbFetch.
document.getElementById("zipInput")?.addEventListener("change", async (e) => {
  const input = e.target;
  const file = input.files?.[0];
  const projectId = input.dataset.projectId;
  input.value = "";
  if (!file || !projectId) return;

  const csrf = document.cookie.split("; ").find((c) => c.startsWith("csrf="))?.split("=")[1] || "";
  const formData = new FormData();
  formData.append("file", file);
  try {
    const res = await fetch(`/api/projects/${projectId}/deploy-zip`, {
      method: "POST",
      headers: { "X-CSRF-Token": csrf },
      body: formData,
    });
    const d = await res.json();
    if (!res.ok) {
      alert(d.error || "не удалось загрузить архив");
      return;
    }
    loadProjects();
    startPolling();
  } catch (err) {
    alert("Ошибка загрузки: " + (err.message || err));
  }
});

document.getElementById("projectForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const res = await nbFetch("/api/projects", {
    method: "POST",
    body: JSON.stringify({
      name: f.name.value,
      repoUrl: f.repoUrl.value || undefined,
      domain: f.domain.value || undefined,
    }),
  });
  if (res.ok) {
    f.reset();
    loadProjects();
  }
});

loadProjects();
