// Список проектов + создание + кнопка деплоя.
// Деплой реальный (см. services/worker): git clone готовой статики → /p/<id>/.
// Пока status="deploying" — опрашиваем список раз в 2 сек, чтобы обновить карточку.
let pollTimer = null;

function statusLabel(p) {
  if (p.status === "deploying") return "⏳ Деплой идёт…";
  if (p.status === "live") return `✅ Опубликован: <a href="${p.deployUrl}" target="_blank" rel="noopener">${p.deployUrl}</a>`;
  if (p.status === "error") return `❌ Ошибка: ${p.lastError || "неизвестная ошибка"}`;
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
        <h3>${p.name}</h3>
        <p class="hint">${p.repoUrl || "без репозитория"} · ${p.domain || "без домена"}</p>
        <p class="msg">${statusLabel(p)}</p>
        <button class="btn-ghost" data-id="${p.id}" ${p.status === "deploying" ? "disabled" : ""}>
          ${p.status === "live" ? "Передеплоить" : "Деплой"}
        </button>
      </div>`
    )
    .join("");
  box.querySelectorAll("button[data-id]").forEach((b) =>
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
