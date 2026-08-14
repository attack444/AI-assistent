// ИИ-конструктор: старт генерации → SSE-стрим событий → превью → публикация.
let currentId = null;

function logLine(html) {
  const box = document.getElementById("log");
  const div = document.createElement("div");
  div.innerHTML = html;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function renderEvent(ev) {
  const p = ev.payload || {};
  if (ev.type === "message") return logLine(`🧑 <b>задача:</b> ${escapeHtml(p.text || "")}`);
  if (ev.type === "action") {
    const map = { generate: "✍️ генерирую код", write: "💾 пишу файлы", verify: "🔎 проверяю (headless)", reflect: "🤔 анализирую ошибки" };
    return logLine(`<span style="color:#4f46e5">${map[p.action] || p.action}</span>${p.step ? " · шаг " + p.step : ""}`);
  }
  if (ev.type === "observation") {
    if (p.action === "generate") return logLine(`&nbsp;&nbsp;↳ ${escapeHtml(p.summary || "")} <span class="hint">(${p.model}, ${p.costRub} ₽)</span>`);
    if (p.action === "write") return logLine(`&nbsp;&nbsp;↳ записаны: ${(p.written || []).join(", ")}`);
    if (p.action === "verify") return logLine(`&nbsp;&nbsp;↳ проверка: ${p.ok ? "✅ ок" : "❌ " + (p.consoleErrors || []).join("; ")} <span class="hint">[${p.mode}]</span>`);
  }
  if (ev.type === "done") return logLine(`<b style="color:#16a34a">✅ готово</b> · файлы: ${(p.files || []).join(", ")} · итого ${p.costRub} ₽`);
  if (ev.type === "error") return logLine(`<b style="color:#dc2626">ошибка:</b> ${escapeHtml(p.message || "")}`);
}

function escapeHtml(s) { return String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])); }

document.getElementById("go").addEventListener("click", async () => {
  const prompt = document.getElementById("prompt").value.trim();
  const kind = document.getElementById("kind").value;
  if (prompt.length < 3) { document.getElementById("msg").textContent = "опиши задачу"; return; }
  document.getElementById("log").innerHTML = "";
  document.getElementById("preview").style.display = "none";
  document.getElementById("publish").style.display = "none";
  document.getElementById("msg").textContent = "запускаю…";

  const res = await nbFetch("/api/build", { method: "POST", body: JSON.stringify({ prompt, kind }) });
  const d = await res.json();
  if (!res.ok) { document.getElementById("msg").textContent = d.error || JSON.stringify(d.details); return; }
  currentId = d.generationId;
  document.getElementById("msg").textContent = "агент работает…";

  // SSE-стрим событий агента.
  const es = new EventSource(`/api/build/${currentId}/events`);
  es.onmessage = (m) => {
    const ev = JSON.parse(m.data);
    if (ev.type === "end") { es.close(); onFinished(); return; }
    renderEvent(ev);
    if (ev.type === "done") { es.close(); onFinished(); }
  };
  es.onerror = () => es.close();
});

let finishing = false;
async function onFinished() {
  if (finishing) return; // событие done и end могут прийти оба
  finishing = true;
  // Гонка: событие "done" эмитится чуть раньше, чем воркер проставит статус в БД.
  // Поэтому поллим статус, пока не станет done/failed.
  for (let i = 0; i < 10; i++) {
    const res = await fetch(`/api/build/${currentId}`);
    const { generation } = await res.json();
    if (generation.status === "done" || generation.status === "failed") {
      document.getElementById("msg").textContent = `статус: ${generation.status}`;
      if (generation.status === "done") {
        const frame = document.getElementById("preview");
        frame.src = `/api/build/${currentId}/preview?ts=${Date.now()}`;
        frame.style.display = "block";
        document.getElementById("previewHint").style.display = "none";
        document.getElementById("publish").style.display = "inline-block";
      }
      finishing = false;
      return;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  finishing = false;
}

document.getElementById("publish").addEventListener("click", async () => {
  const res = await nbFetch(`/api/build/${currentId}/publish`, { method: "POST" });
  const d = await res.json();
  document.getElementById("pubMsg").textContent = res.ok ? `опубликовано (${d.published}: ${d.slug})` : d.error;
});
