// Дашборд аналитики: тянем агрегаты и рисуем графики Chart.js.
let charts = {};

async function load() {
  const from = document.getElementById("from").value;
  const to = document.getElementById("to").value;
  const qs = new URLSearchParams();
  if (from) qs.set("from", from);
  if (to) qs.set("to", to);
  const res = await fetch("/api/admin/analytics?" + qs.toString());
  if (!res.ok) { alert("Нет доступа (нужна роль admin)"); return; }
  const d = await res.json();

  document.getElementById("totalEvents").textContent = d.totals.events;
  document.getElementById("uniqSessions").textContent = d.totals.uniqueSessions;
  document.getElementById("uniqUsers").textContent = d.totals.uniqueUsers;

  drawByDay(d);

  const labels = d.byEvent.map((x) => x.name);
  const counts = d.byEvent.map((x) => x.count);
  draw("byEvent", "bar", labels, counts, "События");

  const siteLabels = Object.keys(d.bySite);
  const siteCounts = siteLabels.map((s) => d.bySite[s]);
  draw("bySite", "bar", siteLabels, siteCounts, "По сайтам");
}

function drawByDay(d) {
  if (charts.byDay) charts.byDay.destroy();
  const colors = ["#6366f1", "#22c55e", "#f59e0b", "#ef4444", "#06b6d4", "#a855f7", "#f97316", "#84cc16"];
  charts.byDay = new Chart(document.getElementById("byDay"), {
    type: "line",
    data: {
      labels: d.days,
      datasets: d.series.map((s, i) => ({
        label: s.name,
        data: s.data,
        borderWidth: 2,
        tension: 0.3,
        borderColor: colors[i % colors.length],
        backgroundColor: colors[i % colors.length],
        fill: false,
      })),
    },
    options: { responsive: true, plugins: { legend: { display: true } } },
  });
}

function draw(id, type, labels, data, label) {
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart(document.getElementById(id), {
    type,
    data: { labels, datasets: [{ label, data, borderWidth: 2, tension: 0.3 }] },
    options: { responsive: true, plugins: { legend: { display: true } } },
  });
}

document.getElementById("reload").addEventListener("click", load);
load();
