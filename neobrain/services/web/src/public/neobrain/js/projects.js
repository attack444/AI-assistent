// =============================================================================
//  «Мои сайты»: список проектов, статус деплоя, ссылка на опубликованный сайт,
//  кнопки «Открыть / Перезапустить / Загрузить ZIP / Поделиться / Удалить».
//
//  Умный деплой: у проекта есть git-репозиторий → /deploy (git clone); сайт
//  собран в чате (без репозитория) → /deploy-local (тот же пайплайн
//  безопасности по папке проекта). Пока статус "deploying" — опрашиваем
//  список раз в 2 сек, чтобы карточка обновилась.
// =============================================================================
let pollTimer = null;

function statusBadge(p) {
  if (p.status === "deploying") return '<span class="badge badge-deploying">⏳ Деплой…</span>';
  if (p.status === "error") return '<span class="badge badge-error">❌ Ошибка</span>';
  if (p.status === "live") {
    if (p.published) {
      return '<span class="badge badge-live">✅ Опубликован</span>';
    }
    return '<span class="badge badge-draft">📝 Черновик</span>';
  }
  return '<span class="badge badge-idle">Создан</span>';
}

function siteUrl(p) {
  // Для ОПУБЛИКОВАННЫХ проектов — публичный поддомен.
  // Для ЧЕРНОВИКОВ — preview по /p/<id>/ (статичный) или localhost-подобный
  // (dynamic работает только на поддомене, поэтому там preview = поддомен).
  if (p.published) {
    if (p.type === "dynamic" && p.slug) return `https://${p.slug}.neobrain.site/`;
    if (p.type === "static" && p.slug) return `https://${p.slug}.neobrain.site/`;
  }
  // Черновик: preview
  if (p.type === "dynamic" && p.slug) {
    // Dynamic preview через поддомен тоже работает (proxy_pass на web)
    return `https://${p.slug}.neobrain.site/`;
  }
  if (!p.deployUrl) return "";
  try {
    return new URL(p.deployUrl, window.location.origin).toString();
  } catch {
    return "";
  }
}

function fmtDate(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("ru-RU", {
      day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return "";
  }
}

async function loadProjects() {
  const res = await fetch("/api/projects");
  const box = document.getElementById("projectList");
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    box.innerHTML = `
      <div class="card" style="text-align:center;padding:40px 24px;grid-column:1/-1">
        <div style="font-size:2.5rem;margin-bottom:12px">⚠️</div>
        <h2 style="margin:0 0 10px;font-size:1.2rem">${res.status === 401 ? "Сессия истекла" : "Не удалось загрузить проекты"}</h2>
        <p class="hint" style="margin:0 0 18px">${escapeHtml(err.error || ("Ошибка " + res.status))}</p>
        <a class="btn" href="/neobrain/login">Войти</a>
      </div>`;
    return;
  }
  const { projects } = await res.json();
  if (!projects || projects.length === 0) {
    box.innerHTML = `
      <div class="card" style="text-align:center;padding:48px 24px;grid-column:1/-1;background:linear-gradient(180deg,var(--panel) 0%,rgba(0,0,0,0) 100%);border:1px dashed var(--brand);">
        <div style="font-size:3.5rem;margin-bottom:16px">✨</div>
        <h2 style="margin:0 0 12px;font-size:1.6rem">Добро пожаловать в NeoBrain</h2>
        <p class="lead" style="margin:0 auto 32px;max-width:600px;font-size:1rem">
          Здесь будут ваши проекты. Создание первого сайта занимает всего 3 шага.
        </p>
        
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:20px;max-width:800px;margin:0 auto 32px;text-align:left;">
          <div style="padding:16px;background:var(--bg);border-radius:8px;border:1px solid var(--line);">
            <div style="font-size:1.2rem;font-weight:bold;color:var(--brand);margin-bottom:8px;">Шаг 1</div>
            <div style="font-weight:600;margin-bottom:4px;">Придумайте идею</div>
            <div style="color:var(--muted);font-size:0.85rem;">Расскажите, какой сайт вам нужен. Это может быть лендинг, визитка или магазин.</div>
          </div>
          <div style="padding:16px;background:var(--bg);border-radius:8px;border:1px solid var(--line);">
            <div style="font-size:1.2rem;font-weight:bold;color:var(--brand);margin-bottom:8px;">Шаг 2</div>
            <div style="font-weight:600;margin-bottom:4px;">Создайте сайт</div>
            <div style="color:var(--muted);font-size:0.85rem;">Нажмите кнопку ниже. Агент задаст пару вопросов и приступит к работе.</div>
          </div>
          <div style="padding:16px;background:var(--bg);border-radius:8px;border:1px solid var(--line);">
            <div style="font-size:1.2rem;font-weight:bold;color:var(--brand);margin-bottom:8px;">Шаг 3</div>
            <div style="font-weight:600;margin-bottom:4px;">Получите результат</div>
            <div style="color:var(--muted);font-size:0.85rem;">Когда всё готово — нажмите «Опубликовать», и сайт появится на поддомене или вашем домене.</div>
          </div>
        </div>

        <div class="cta" style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap">
          <button type="button" class="btn" onclick="document.getElementById('openCreateModal').click()" style="padding:14px 32px;font-size:1.1rem">🚀 Создать первый сайт</button>
          <a class="btn-ghost" href="/neobrain/examples" style="padding:14px 24px">Посмотреть примеры</a>
        </div>
        <p class="hint" style="margin-top:24px">Уже есть готовый сайт? Загрузите ZIP прямо в чате.</p>
      </div>`;
    stopPolling();
    return;
  }
  box.innerHTML = projects
    .map((p) => {
      const url = siteUrl(p);
      return `<div class="proj-row">
        <div class="proj-main">
          <div class="proj-name-wrap">
            <span class="proj-name">${escapeHtml(p.name)}</span>
            ${statusBadge(p)}
          </div>
          <div class="proj-sub">
            ${p.slug ? `<a class="proj-domain" href="/s/${encodeURIComponent(p.slug)}/dashboard">${escapeHtml(p.slug)}.neobrain.site</a>` : `<span class="proj-domain">домен не задан</span>`}
            <span class="proj-type">${p.type === "dynamic" ? "⚙ dynamic" : "🌐 static"}</span>
            ${p.repoUrl ? `<span class="proj-repo" title="${escapeHtml(p.repoUrl)}">${escapeHtml(p.repoUrl.split("/").slice(-2).join("/"))}</span>` : ""}
            ${p.lastDeployedAt ? `<span class="proj-time">· ${fmtDate(p.lastDeployedAt)}</span>` : ""}
          </div>
          ${p.status === "error" && p.lastError ? `<p class="msg site-error" style="margin:6px 0 0;font-size:0.8rem">Ошибка: ${escapeHtml(p.lastError)}</p>` : ""}
          ${p.type === "dynamic" && p.status === "live" ? `<p class="msg metrics-row" data-id="${p.id}" style="font-size:0.8rem;color:#7fe1f4;margin:4px 0 0">⏳ Метрики…</p>` : ""}
          ${p.type === "static" && p.status === "live" ? `<p class="msg visits-row" data-id="${p.id}" style="font-size:0.8rem;color:var(--muted);margin:4px 0 0">⏳ Посещения…</p>` : ""}
          ${p.status === "live" ? `<p class="msg deploys-row" data-id="${p.id}" data-name="${escapeHtml(p.name)}" style="font-size:0.8rem;color:var(--muted);margin:4px 0 0">🚀 История деплоев…</p>` : ""}
        </div>
        <div class="proj-actions">
          ${p.slug ? `<a class="btn" href="/s/${encodeURIComponent(p.slug)}/dashboard" style="padding:8px 16px;background:linear-gradient(135deg,var(--brand),var(--brand2));color:#fff;border:none;border-radius:8px;font-weight:600;text-decoration:none;font-size:0.85rem;white-space:nowrap">Открыть →</a>` : `<a class="btn-ghost" href="/neobrain/chat?project=${encodeURIComponent(p.id)}" style="padding:8px 16px;border:1px solid var(--line);color:var(--ink);border-radius:8px;font-weight:600;text-decoration:none;font-size:0.85rem;white-space:nowrap">✏️ В IDE</a>`}
          <details class="proj-more">
            <summary class="proj-more-summary" title="Дополнительные действия">⋯</summary>
            <div class="proj-more-menu">
              ${p.status === "live" && url ? (p.published ? `<a class="btn-ghost" href="${escapeHtml(url)}" target="_blank" rel="noopener" style="text-align:left">🚀 Открыть сайт</a>` : `<a class="btn-ghost" href="${escapeHtml(url)}" target="_blank" rel="noopener" style="text-align:left">👁 Открыть черновик</a>`) : ""}
              ${p.status === "live" && !p.published ? `<button class="btn publish-btn" data-id="${p.id}" style="text-align:left">📢 Опубликовать</button>` : ""}
              ${p.status === "live" && p.published ? `<button class="btn-ghost unpublish-btn" data-id="${p.id}" title="Сайт перестанет быть доступен по поддомену" style="text-align:left">Снять с публикации</button>` : ""}
              <button class="btn-ghost deploy-btn" data-id="${p.id}" ${p.status === "deploying" ? "disabled" : ""} style="text-align:left">${p.status === "live" ? "🔄 Передеплой" : "📦 Задеплоить"}</button>
              <button class="btn-ghost zip-btn" data-id="${p.id}" ${p.status === "deploying" ? "disabled" : ""} style="text-align:left">📦 Загрузить ZIP</button>
              ${p.status === "live" && url ? `<button class="btn-ghost share-btn" data-url="${escapeHtml(url)}" style="text-align:left">🔗 Поделиться</button>` : ""}
              <button class="btn-ghost domain-btn" data-id="${p.id}" data-name="${escapeHtml(p.name)}" title="Настроить домен" style="text-align:left">🌐 Домен</button>
              <button class="btn-ghost memory-btn" data-id="${p.id}" title="Посмотреть память проекта" style="text-align:left">🧠 Память</button>
              <button class="btn-ghost errors-btn" data-id="${p.id}" title="Посмотреть ошибки сайта" style="text-align:left">🚨 Ошибки</button>
              <button class="btn-ghost rollback-btn" data-id="${p.id}" title="Откатить последнее изменение агента" style="text-align:left">↩️ Откатить</button>
              <button class="btn-danger delete-btn" data-id="${p.id}" data-name="${escapeHtml(p.name)}" style="text-align:left">🗑 Удалить</button>
            </div>
          </details>
        </div>
      </div>`;
    })
    .join("");

  // Phase 6.4: асинхронно подгружаем метрики для dynamic-live проектов
  loadMetrics();
  loadVisits();
  loadDeploys();

  box.querySelectorAll(".deploy-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.id;
      b.disabled = true;
      // Умный деплой: git-репозиторий → /deploy, сайт из чата → /deploy-local.
      const project = projects.find((pr) => pr.id === id);
      const endpoint = project && project.repoUrl ? `/api/projects/${id}/deploy` : `/api/projects/${id}/deploy-local`;
      const res = await nbFetch(endpoint, { method: "POST" });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || "Не удалось поставить деплой в очередь", "error");
        b.disabled = false;
        return;
      }
      loadProjects();
      startPolling();
    })
  );

  // Публикация: проект уже задеплоен (status=live), но published=false.
  // Создаёт поддомен <slug>.neobrain.site через worker.
  box.querySelectorAll(".publish-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.id;
      b.disabled = true;
      try {
        const res = await nbFetch(`/api/projects/${id}/publish`, { method: "POST" });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) {
          showToast(d.error || "Не удалось опубликовать", "error");
          b.disabled = false;
          return;
        }
        // Подождём 2 сек (worker создаёт поддомен + cron применяет nginx)
        setTimeout(loadProjects, 2000);
      } catch (e) {
        showToast("Ошибка сети: " + e.message, "error");
        b.disabled = false;
      }
    })
  );

  // Снятие с публикации: поддомен перестаёт отдавать сайт.
  box.querySelectorAll(".unpublish-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      if (!confirm("Снять сайт с публикации? Поддомен перестанет открываться. Деплой и черновик останутся.")) return;
      const id = b.dataset.id;
      b.disabled = true;
      try {
        const res = await nbFetch(`/api/projects/${id}/unpublish`, { method: "POST" });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) {
          showToast(d.error || "Не удалось снять с публикации", "error");
          b.disabled = false;
          return;
        }
        setTimeout(loadProjects, 2000);
      } catch (e) {
        showToast("Ошибка сети: " + e.message, "error");
        b.disabled = false;
      }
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

  // --- Домен: поддомен + свой домен ---
  box.querySelectorAll(".domain-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.id;
      const name = b.dataset.name || "проект";
      const modal = document.getElementById("domainModal");
      const body = document.getElementById("domainBody");
      if (!modal || !body) return;

      body.innerHTML = '<p class="hint">Загрузка...</p>';
      modal.hidden = false;

      try {
        const res = await nbFetch(`/api/projects/${id}/domain`);
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || "Ошибка загрузки");
        renderDomainModal(id, name, d);
      } catch (err) {
        body.innerHTML = `<p class="msg site-error">Ошибка: ${escapeHtml(err.message)}</p>`;
      }
    })
  );

  function renderDomainModal(projectId, projectName, data) {
    const body = document.getElementById("domainBody");
    const sub = data.subdomain;
    const cust = data.custom;

    let subBlock = "";
    if (sub) {
      const statusColor = sub.status === "live" ? "var(--ok)" : sub.status === "pending" ? "#ffd700" : "#ff8a80";
      const statusText = sub.status === "live" ? "✅ Активен" : sub.status === "pending" ? "⏳ Ожидает SSL" : "❌ Ошибка";
      subBlock = `
        <div style="padding:14px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;margin-bottom:12px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
            <b>${escapeHtml(sub.host)}</b>
            <span style="font-size:0.8rem;color:${statusColor}">${statusText}</span>
          </div>
          ${sub.status === "live" ? `<a href="${escapeHtml(sub.url)}" target="_blank" rel="noopener" style="color:#7fe1f4;font-size:0.85rem">Открыть →</a>` : ""}
          ${sub.error ? `<p class="hint" style="color:#ff8a80;margin-top:6px;font-size:0.75rem">${escapeHtml(sub.error)}</p>` : ""}
        </div>
      `;
    } else {
      subBlock = `
        <div style="padding:14px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;margin-bottom:12px">
          <p class="hint" style="margin:0 0 10px">Бесплатный поддомен на neobrain.site</p>
          <button class="btn domain-sub-btn" data-id="${escapeHtml(projectId)}">Подключить поддомен</button>
        </div>
      `;
    }

    let custBlock = "";
    if (cust) {
      const statusColor = cust.status === "live" ? "var(--ok)" : cust.status === "pending" ? "#ffd700" : "#ff8a80";
      const statusText = cust.status === "live" ? "✅ Активен" : cust.status === "pending" ? "⏳ Проверяем DNS / SSL" : "❌ Ошибка";
      custBlock = `
        <div style="padding:14px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
            <b>${escapeHtml(cust.domain)}</b>
            <span style="font-size:0.8rem;color:${statusColor}">${statusText}</span>
          </div>
          ${cust.status === "live" ? `<a href="${escapeHtml(cust.url)}" target="_blank" rel="noopener" style="color:#7fe1f4;font-size:0.85rem">Открыть →</a>` : ""}
          ${cust.error ? `<p class="hint" style="color:#ff8a80;margin-top:6px;font-size:0.75rem">${escapeHtml(cust.error)}</p>` : ""}
        </div>
      `;
    } else {
      custBlock = `
        <div style="padding:14px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px">
          <p class="hint" style="margin:0 0 6px">Свой домен (например, kofe.ru)</p>
          <p class="hint" style="margin:0 0 10px;font-size:0.78rem;opacity:0.7">
            Добавьте A-запись у регистратора: <code>@ → 77.91.94.29</code>
          </p>
          <div style="display:flex;gap:8px">
            <input id="customDomainInput" placeholder="kofe.ru" style="flex:1;padding:10px;background:var(--input-bg,#111);border:1px solid var(--line,#333);border-radius:6px;color:var(--ink,#fff);font-size:0.9rem">
            <button class="btn domain-custom-btn" data-id="${escapeHtml(projectId)}">Подключить</button>
          </div>
          <p id="domainError" class="hint" style="color:#ff8a80;margin-top:6px;font-size:0.8rem"></p>
        </div>
      `;
    }

    body.innerHTML = `
      <p class="hint" style="margin:0 0 12px">Проект: <b>${escapeHtml(projectName)}</b></p>
      <h4 style="margin:16px 0 8px;font-size:0.95rem">Поддомен</h4>
      ${subBlock}
      <h4 style="margin:16px 0 8px;font-size:0.95rem">Свой домен</h4>
      ${custBlock}
    `;

    // Кнопка "Подключить поддомен"
    const subBtn = body.querySelector(".domain-sub-btn");
    if (subBtn) {
      subBtn.addEventListener("click", async () => {
        subBtn.disabled = true;
        subBtn.textContent = "Подключаю...";
        try {
          const r = await nbFetch(`/api/projects/${projectId}/domain`, {
            method: "POST",
            body: JSON.stringify({ type: "subdomain" }),
          });
          const rd = await r.json();
          if (!r.ok) {
            subBtn.disabled = false;
            subBtn.textContent = "Подключить поддомен";
            showToast(rd.error || "Ошибка подключения", "error");
            return;
          }
          // Обновляем модалку — ждём, пока cron применит (до 1 минуты)
          setTimeout(() => {
            nbFetch(`/api/projects/${projectId}/domain`).then((rr) => rr.json()).then((dd) => renderDomainModal(projectId, projectName, dd));
          }, 3000);
        } catch (err) {
          subBtn.disabled = false;
          subBtn.textContent = "Подключить поддомен";
          showToast("Ошибка: " + err.message, "error");
        }
      });
    }

    // Кнопка "Подключить свой домен"
    const custBtn = body.querySelector(".domain-custom-btn");
    if (custBtn) {
      custBtn.addEventListener("click", async () => {
        const input = document.getElementById("customDomainInput");
        const errEl = document.getElementById("domainError");
        const domain = (input?.value || "").trim().toLowerCase();
        if (!domain) {
          if (errEl) errEl.textContent = "Введите домен";
          return;
        }
        custBtn.disabled = true;
        custBtn.textContent = "Подключаю...";
        try {
          const r = await nbFetch(`/api/projects/${projectId}/domain`, {
            method: "POST",
            body: JSON.stringify({ type: "custom", domain }),
          });
          const rd = await r.json();
          if (!r.ok) {
            custBtn.disabled = false;
            custBtn.textContent = "Подключить";
            if (errEl) errEl.textContent = rd.error || "Ошибка";
            return;
          }
          setTimeout(() => {
            nbFetch(`/api/projects/${projectId}/domain`).then((rr) => rr.json()).then((dd) => renderDomainModal(projectId, projectName, dd));
          }, 3000);
        } catch (err) {
          custBtn.disabled = false;
          custBtn.textContent = "Подключить";
          if (errEl) errEl.textContent = "Ошибка: " + err.message;
        }
      });
    }
  }

  box.querySelectorAll(".errors-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.id;
      const modal = document.getElementById("errorsModal");
      const list = document.getElementById("errorsList");
      list.innerHTML = '<p class="hint">Загрузка...</p>';
      modal.hidden = false;

      try {
        const res = await fetch(`/api/projects/${id}/errors`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Ошибка загрузки");

        if (!data.errors || data.errors.length === 0) {
          list.innerHTML = '<p class="hint">Ошибок не найдено. Сайт работает отлично!</p>';
          return;
        }

        list.innerHTML = data.errors.map((e) => `
          <div style="padding:12px;border-bottom:1px solid rgba(255,255,255,0.1)">
            <div style="color:#ff8a80;font-weight:bold;margin-bottom:4px">${escapeHtml(e.message)}</div>
            <div style="font-size:0.75rem;opacity:0.7;margin-bottom:4px">${fmtDate(e.createdAt)}</div>
            <div style="font-size:0.75rem;opacity:0.5;word-break:break-all">${escapeHtml(e.url || "")}</div>
          </div>
        `).join("");

      } catch (err) {
        list.innerHTML = `<p class="msg site-error">Ошибка: ${escapeHtml(err.message)}</p>`;
      }
    })
  );

  box.querySelectorAll(".memory-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.id;
      const modal = document.getElementById("memoryModal");
      const list = document.getElementById("memoryList");
      list.innerHTML = '<p class="hint">Загрузка...</p>';
      modal.hidden = false;

      try {
        const res = await fetch(`/api/projects/${id}/memory`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Ошибка загрузки");

        if (!data.memories || data.memories.length === 0) {
          list.innerHTML = '<p class="hint">Пока ничего не запомнено. Агент добавит факты, когда вы расскажете о дизайне или правилах проекта.</p>';
          return;
        }

        list.innerHTML = data.memories.map((m) => `
          <div style="display:flex;justify-content:space-between;align-items:flex-start;padding:12px;border-bottom:1px solid rgba(255,255,255,0.1);gap:10px">
            <div>
              <div style="font-size:0.9rem">${escapeHtml(m.content)}</div>
              <div style="font-size:0.7rem;opacity:0.5;margin-top:4px">${m.category} · ${fmtDate(m.createdAt)}</div>
            </div>
            <button class="btn-ghost del-mem-btn" data-memid="${m.id}" data-projid="${id}" style="color:#ff8a80;padding:4px 8px;flex-shrink:0">✕</button>
          </div>
        `).join("");

        list.querySelectorAll(".del-mem-btn").forEach((delBtn) => {
          delBtn.addEventListener("click", async () => {
            if (!confirm("Удалить этот факт из памяти?")) return;
            delBtn.disabled = true;
            const delRes = await (window.nbFetch || fetch)(`/api/projects/${delBtn.dataset.projid}/memory/${delBtn.dataset.memid}`, { method: "DELETE" });
            if (delRes.ok) {
              delBtn.closest("div[style*='border-bottom']").remove();
            } else {
              showToast("Ошибка удаления", "error");
              delBtn.disabled = false;
            }
          });
        });

      } catch (err) {
        list.innerHTML = `<p class="msg site-error">Ошибка: ${escapeHtml(err.message)}</p>`;
      }
    })
  );

  box.querySelectorAll(".rollback-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      if (!confirm("Откатить последнее изменение? Текущая версия файлов будет заменена предыдущей.")) return;
      b.disabled = true;
      try {
        const res = await nbFetch(`/api/projects/${b.dataset.id}/rollback`, { method: "POST" });
        const d = await res.json();
        if (!res.ok) {
          showToast(d.error || "Не удалось откатить проект", "error");
          b.disabled = false;
          return;
        }
        showToast(d.message || "Откат выполнен", "success");
        loadProjects();
        startPolling(); // если запустился редеплой
      } catch (err) {
        if (window.showToast) showToast("Ошибка отката: " + (err.message || err), "error"); else alert("Ошибка отката");
        b.disabled = false;
      }
    })
  );

  box.querySelectorAll(".delete-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      if (!confirm(`Удалить сайт «${b.dataset.name}»? Сайт перестанет открываться.`)) return;
      b.disabled = true;
      try {
        const res = await nbFetch(`/api/projects/${b.dataset.id}`, { method: "DELETE" });
        const d = await res.json();
        if (!res.ok) {
          if (window.showToast) showToast(d.error || "Не удалось удалить проект", "error"); else alert(d.error || "Не удалось удалить проект");
          b.disabled = false;
          return;
        }
        loadProjects();
      } catch (err) {
        if (window.showToast) showToast("Ошибка удаления: " + (err.message || err), "error"); else alert("Ошибка удаления");
        b.disabled = false;
      }
    })
  );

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
  const modal = document.getElementById("shareModal");
  const input = document.getElementById("shareLinkInput");
  document.getElementById("shareCopyMsg").textContent = "";
  input.value = deployUrl;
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
      if (window.showToast) showToast(d.error || "Не удалось загрузить архив", "error"); else alert(d.error || "Не удалось загрузить архив");
      return;
    }
    loadProjects();
    startPolling();
  } catch (err) {
    if (window.showToast) showToast("Ошибка загрузки: " + (err.message || err), "error"); else alert("Ошибка загрузки");
  }
});

document.getElementById("projectForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const typeInput = f.querySelector('input[name="type"]:checked');
  const modeBtn = document.querySelector("[data-create-mode].active");
  const mode = modeBtn ? modeBtn.dataset.createMode : "git";
  const repoUrl = mode === "git" ? (f.repoUrl.value || "").trim() : "";
  const type = mode === "zip" ? "static" : (typeInput ? typeInput.value : "static");

  const res = await nbFetch("/api/projects", {
    method: "POST",
    body: JSON.stringify({
      name: f.name.value,
      repoUrl: mode === "git" ? (f.repoUrl.value || undefined) : undefined,
      domain: mode === "git" ? (f.domain.value || undefined) : undefined,
      type: type,
    }),
  });
  if (res.ok) {
    const data = await res.json().catch(() => ({}));
    f.reset();
    document.querySelectorAll(".project-type-option").forEach((o, i) => {
      o.classList.toggle("active", i === 0);
    });
    var createModal = document.getElementById("createProjectModal");
    if (createModal) createModal.hidden = true;

    // GitHub: сразу запускаем деплой из репозитория.
    if (mode === "git" && repoUrl && data.project && data.project.id) {
      nbFetch("/api/projects/" + data.project.id + "/deploy", { method: "POST" })
        .then(function (r) {
          if (window.showToast) window.showToast(r.ok ? "Деплой запущен — следите в «Мои сайты»" : "Не удалось запустить деплой", r.ok ? "success" : "error");
        })
        .catch(function () {});
    }

    // ZIP: сразу открываем выбор файла для только что созданного проекта.
    if (mode === "zip" && data.project && data.project.id) {
      const zi = document.getElementById("zipInput");
      if (zi) {
        zi.dataset.projectId = data.project.id;
        zi.click();
      }
    }
    if (window.showToast) showToast("Сайт создан", "success");
    loadProjects();
  } else {
    const err = await res.json().catch(() => ({}));
    if (window.showToast) showToast("Ошибка: " + (err.error || res.status), "error"); else alert("Ошибка: " + (err.error || res.status));
  }
});

// Режимы создания: ИИ · ZIP · GitHub
(function createModeInit() {
  var modes = Array.prototype.slice.call(document.querySelectorAll("[data-create-mode]"));
  var ai = document.getElementById("createAiPanel");
  var form = document.getElementById("projectForm");
  if (!modes.length || !ai || !form) return;

  function setMode(mode) {
    modes.forEach(function (b) { b.classList.toggle("active", b.dataset.createMode === mode); });
    ai.hidden = mode !== "ai";
    form.hidden = mode === "ai";
    var showGit = mode === "git";
    form.querySelectorAll('input[name="repoUrl"], input[name="domain"], .project-type-selector').forEach(function (el) {
      el.style.display = showGit ? "" : "none";
    });
  }

  modes.forEach(function (b) {
    b.addEventListener("click", function () { setMode(b.dataset.createMode); });
  });
  setMode("ai");
})();

// Выбор типа: клик по карточке = выбор radio
document.addEventListener("click", (e) => {
  const opt = e.target.closest(".project-type-option");
  if (!opt) return;
  e.preventDefault();
  document.querySelectorAll(".project-type-option").forEach(o => o.classList.remove("active"));
  opt.classList.add("active");
  const radio = opt.querySelector('input[type="radio"]');
  if (radio) radio.checked = true;
});

loadProjects();


// Закрытие модалки памяти
document.getElementById("memoryCloseBtn")?.addEventListener("click", () => {
  document.getElementById("memoryModal").hidden = true;
});

document.getElementById("errorsCloseBtn")?.addEventListener("click", () => {
  document.getElementById("errorsModal").hidden = true;
});

document.getElementById("domainCloseBtn")?.addEventListener("click", () => {
  document.getElementById("domainModal").hidden = true;
});

// Phase 6.4: метрики dynamic-контейнеров (CPU/RAM) из GET /api/projects/:id/metrics.
async function loadMetrics() {
  const rows = document.querySelectorAll(".metrics-row");
  if (!rows.length) return;
  await Promise.all(Array.from(rows).map(async (el) => {
    const id = el.dataset.id;
    try {
      const res = await nbFetch("/api/projects/" + id + "/metrics");
      const d = await res.json();
      if (!d.ok || !d.metrics) { el.textContent = "⚙️ метрики недоступны"; return; }
      const m = d.metrics;
      el.textContent = "⚙️ CPU " + m.cpu.toFixed(1) + "% · RAM " + m.memPct.toFixed(1) + "% (" + m.memUsedMb + "/" + m.memLimitMb + " MB)";
    } catch { el.textContent = "⚙️ метрики: ошибка"; }
  }));
}

// Phase 8: посещения static-сайтов из GET /api/projects/:id/visits.
async function loadVisits() {
  const rows = document.querySelectorAll(".visits-row");
  if (!rows.length) return;
  await Promise.all(Array.from(rows).map(async (el) => {
    const id = el.dataset.id;
    try {
      const res = await nbFetch("/api/projects/" + id + "/visits");
      const d = await res.json();
      if (!d.ok) { el.textContent = "📊 посещения недоступны"; return; }
      const v = d.visits;
      if (v.today === 0 && v.week === 0) {
        el.textContent = "📊 0 посещений сегодня";
        el.style.color = "var(--muted)";
      } else {
        el.innerHTML = `📊 <b>${v.today}</b> сегодня · <b>${v.week}</b> за 7 дней`;
        el.style.color = "var(--muted)";
      }
    } catch { el.textContent = "📊 посещения: ошибка"; }
  }));
}

// Phase 8: история деплоев проекта.
async function loadDeploys() {
  const rows = document.querySelectorAll(".deploys-row");
  if (!rows.length) return;
  await Promise.all(Array.from(rows).map(async (el) => {
    const id = el.dataset.id;
    const name = el.dataset.name || "";
    try {
      const res = await nbFetch("/api/projects/" + id + "/deploys");
      const d = await res.json();
      if (!d.ok) { el.textContent = "🚀 история деплоев: ошибка"; return; }
      if (!d.total) {
        el.textContent = "🚀 ещё не деплоился";
        el.style.color = "var(--muted)";
      } else {
        const last = d.lastSuccessAt ? timeAgo(d.lastSuccessAt) : "—";
        el.innerHTML = `🚀 <b>${d.total}</b> депл. · последний ${last} · <a href="#" style="color:#7fe1f4;text-decoration:none">история</a>`;
        el.style.color = "var(--muted)";
        el.style.cursor = "pointer";
        el.addEventListener("click", (e) => {
          e.preventDefault();
          openDeploysModal(id, name, d.deploys);
        });
      }
    } catch { el.textContent = "🚀 история деплоев: ошибка"; }
  }));
}

function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "только что";
  if (m < 60) return m + " мин назад";
  const h = Math.floor(m / 60);
  if (h < 24) return h + " ч назад";
  const d = Math.floor(h / 24);
  return d + " дн назад";
}

function openDeploysModal(projectId, projectName, deploys) {
  // Простая модалка поверх страницы
  const overlay = document.createElement("div");
  overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px";
  const card = document.createElement("div");
  card.style.cssText = "background:var(--panel);border:1px solid var(--line);border-radius:12px;max-width:640px;width:100%;max-height:80vh;overflow-y:auto;padding:24px;color:var(--ink)";
  const statusIcon = (s) => s === "success" ? "✅" : "❌";
  const fmtDur = (ms) => ms == null ? "—" : (ms < 1000 ? ms + " мс" : (ms/1000).toFixed(1) + " с");
  const fmtDate = (iso) => new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  card.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
      <h3 style="margin:0;font-size:1.1rem">🚀 История деплоев · ${escapeHtml(projectName)}</h3>
      <button type="button" id="deploysCloseBtn" style="background:none;border:none;color:var(--muted);font-size:1.2rem;cursor:pointer">✕</button>
    </div>
    <div style="font-size:0.85rem">
      ${deploys.length === 0 ? '<p style="color:var(--muted)">Пока нет деплоев.</p>' : deploys.map(d => `
        <div style="display:flex;gap:8px;align-items:start;padding:8px 0;border-bottom:1px solid var(--line)">
          <span>${statusIcon(d.status)}</span>
          <div style="flex:1">
            <div><b>${fmtDate(d.createdAt)}</b> · ${fmtDur(d.durationMs)} · <span style="color:var(--muted)">${d.trigger}</span></div>
            ${d.error ? `<div style="color:#fca5a5;font-size:0.8rem;margin-top:4px">${escapeHtml(d.error.slice(0, 200))}</div>` : ''}
          </div>
        </div>
      `).join("")}
    </div>
  `;
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  card.querySelector("#deploysCloseBtn").addEventListener("click", close);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
}


// ============================================================
// Модалка «+ Новый проект» (2026-10-24): открытие/закрытие.
// Форма (#projectForm) уже обрабатывается выше — этот блок
// только управляет видимостью overlay.
// ============================================================
(function createProjectModalInit() {
  var modal = document.getElementById("createProjectModal");
  if (!modal) return;
  var openBtn = document.getElementById("openCreateModal");
  var closeBtn = document.getElementById("closeCreateModal");
  if (openBtn) {
    openBtn.addEventListener("click", function() { modal.hidden = false; });
  }
  if (closeBtn) {
    closeBtn.addEventListener("click", function() { modal.hidden = true; });
  }
  modal.addEventListener("click", function(e) {
    if (e.target === modal) modal.hidden = true;
  });
  // Переход с дашборда по «+ Новый сайт»: сразу открываем создание.
  try {
    if (new URLSearchParams(location.search).get("new") === "1") {
      modal.hidden = false;
      var nameInput = modal.querySelector('input[name="name"]');
      if (nameInput) setTimeout(function () { nameInput.focus(); }, 50);
    }
  } catch (e) { /* ignore */ }
})();


// === proj-row styles === (2026-10-24, таблица проектов)
(function projRowStyles() {
  if (document.getElementById("projRowStyle")) return;
  var st = document.createElement("style");
  st.id = "projRowStyle";
  st.textContent = [
    ".proj-row { display: flex; align-items: center; gap: 16px; padding: 16px 18px; border: 1px solid var(--line); border-radius: 12px; background: var(--panel); transition: border-color .15s; }",
    ".proj-row:hover { border-color: var(--line); }",
    ".proj-main { flex: 1; min-width: 0; }",
    ".proj-name-wrap { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; }",
    ".proj-name { color: var(--ink); font-weight: 600; font-size: 1rem; }",
    ".proj-sub { display: flex; flex-wrap: wrap; gap: 10px; font-size: 0.8rem; color: var(--muted); align-items: center; }",
    ".proj-domain { color: var(--brand); text-decoration: none; font-family: ui-monospace, monospace; }",
    ".proj-domain:hover { text-decoration: underline; }",
    ".proj-type { padding: 1px 8px; background: rgba(129,140,248,.08); border: 1px solid rgba(129,140,248,.18); border-radius: 999px; color: var(--brand); font-size: 0.72rem; }",
    ".proj-repo { color: var(--muted); font-family: ui-monospace, monospace; font-size: 0.75rem; }",
    ".proj-time { color: var(--muted); }",
    ".proj-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }",
    ".proj-more { position: relative; }",
    ".proj-more-summary { list-style: none; cursor: pointer; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; color: var(--muted); font-size: 1.1rem; line-height: 1; }",
    ".proj-more-summary::-webkit-details-marker { display: none; }",
    ".proj-more-summary:hover { background: var(--badge-bg); color: var(--ink); }",
    ".proj-more[open] .proj-more-summary { background: var(--badge-bg); }",
    ".proj-more-menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 50; min-width: 220px; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 6px; display: flex; flex-direction: column; gap: 2px; box-shadow: 0 12px 40px rgba(0,0,0,.5); }",
    ".proj-more-menu > * { display: block; width: 100%; padding: 8px 12px; border: 0; background: transparent; color: var(--ink); font-size: 0.85rem; text-align: left; border-radius: 6px; cursor: pointer; text-decoration: none; }",
    ".proj-more-menu > *:hover { background: var(--line); }",
    ".proj-more-menu .btn-danger { color: var(--danger, #b91c1c); }",
    ".proj-more-menu .btn-danger:hover { background: rgba(239,68,68,.1); }"
  ].join("\n");
  document.head.appendChild(st);
})();
