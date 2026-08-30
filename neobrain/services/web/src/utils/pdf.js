// =============================================================================
//  Генерация PDF-отчётов.
//
//  Почему не стандартные шрифты PDFKit (Helvetica и т.п.): они не содержат
//  кириллицы, а отчёты у нас полностью на русском. Используем встроенный
//  DejaVuSans (скопирован в src/assets/fonts/ — см. LICENSE файла шрифта
//  в системном пакете fonts-dejavu, распространение разрешено) — он покрывает
//  и кириллицу, и базовую латиницу. Так контейнеру не нужны системные шрифты
//  (node:22-alpine их не содержит).
// =============================================================================
const path = require("path");
const PDFDocument = require("pdfkit");

const FONT_DIR = path.join(__dirname, "..", "assets", "fonts");
const FONT_REGULAR = path.join(FONT_DIR, "DejaVuSans.ttf");
const FONT_BOLD = path.join(FONT_DIR, "DejaVuSans-Bold.ttf");

const FONT = "DejaVuSans";
const FONT_B = "DejaVuSans-Bold";

// Короткий русский хелпер: обрезаем значение для компактности в PDF.
function clip(value, max) {
  const s = String(value ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

function fmtDate(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("ru-RU", {
      day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return "";
  }
}

// Собрать PDF-отчёт SEO-аудита из записи SeoAuditReport.
// report = { id, title, createdAt, summary: { total, withIssues }, results: [...] }
// Возвращает Promise<Buffer>.
function buildSeoAuditPdf(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50, bufferPages: true });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    // Встроенные шрифты с кириллицей.
    doc.registerFont(FONT, FONT_REGULAR);
    doc.registerFont(FONT_B, FONT_BOLD);

    const results = Array.isArray(report.results) ? report.results : [];
    const summary = report.summary || {};
    const total = Number(summary.total ?? results.length) || 0;
    const withIssues = Number(summary.withIssues ?? results.filter((r) => r.issues && r.issues.length).length) || 0;
    const clean = Math.max(total - withIssues, 0);

    // --- Титул + сводка -----------------------------------------------------
    doc.font(FONT_B).fontSize(20).fillColor("#111").text(report.title || "Отчёт SEO-аудита");
    doc.moveDown(0.3);
    doc.font(FONT).fontSize(10).fillColor("#666")
      .text("NeoBrain.site — SEO-аудит" + (fmtDate(report.createdAt) ? " · " + fmtDate(report.createdAt) : ""));
    doc.moveDown(0.9);

    doc.font(FONT_B).fontSize(14).fillColor("#111").text("Сводка");
    doc.moveDown(0.25);
    doc.font(FONT).fontSize(11).fillColor("#333");
    doc.text(`Проверено страниц: ${total}`);
    doc.text(`С проблемами: ${withIssues}`);
    doc.text(`Без замечаний: ${clean}`);
    doc.moveDown(0.9);

    // --- Детали по каждой странице ------------------------------------------
    doc.font(FONT_B).fontSize(14).fillColor("#111").text("Результаты проверки");
    doc.moveDown(0.4);

    results.forEach((r, i) => {
      // Перенос на новую страницу, если места мало.
      if (doc.y > 720) doc.addPage();

      const url = clip(r.url, 180) || "(нет URL)";
      const statusOk = r.ok !== false && !r.error;
      const statusLine = r.status
        ? `HTTP ${r.status}${r.ms ? ` · ${r.ms} мс` : ""}`
        : (r.error ? clip(r.error, 120) : "страница недоступна");

      doc.font(FONT_B).fontSize(11).fillColor("#111").text(`${i + 1}. ${url}`);
      doc.font(FONT).fontSize(9).fillColor(statusOk ? "#1a7f37" : "#c0392b").text(statusLine);
      doc.fillColor("#333");

      const fields = [];
      if (r.title) fields.push(["title", clip(r.title, 300)]);
      else if (statusOk) fields.push(["title", "— нет <title>"]);
      if (r.description) fields.push(["description", clip(r.description, 300)]);
      else if (statusOk) fields.push(["description", "— нет meta description"]);
      if (r.h1) fields.push(["h1", clip(r.h1, 200)]);
      if (r.canonical) fields.push(["canonical", clip(r.canonical, 200)]);

      for (const [k, v] of fields) {
        doc.font(FONT).fontSize(9).fillColor("#333").text(`${k}: ${v}`, { width: 500 });
      }

      const issues = Array.isArray(r.issues) ? r.issues : [];
      if (issues.length) {
        doc.font(FONT_B).fontSize(9).fillColor("#111").text("Проблемы:");
        issues.forEach((iss) => {
          doc.font(FONT).fontSize(9).fillColor("#c0392b").text("— " + clip(iss, 200), { width: 500 });
        });
      }

      doc.fillColor("#000");
      doc.moveDown(0.7);
    });

    // --- Футер на всех страницах ---------------------------------------------
    const pages = doc.bufferedPageRange();
    for (let i = pages.start; i < pages.start + pages.count; i++) {
      doc.switchToPage(i);
      doc.font(FONT).fontSize(8).fillColor("#999");
      doc.text(
        `NeoBrain.site · SEO-аудит · страница ${i - pages.start + 1} из ${pages.count}`,
        50, doc.page.height - 40, { width: 500, align: "center" }
      );
    }

    doc.end();
  });
}

module.exports = { buildSeoAuditPdf };
