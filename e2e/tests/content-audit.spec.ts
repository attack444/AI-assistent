import { test } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";

// Контентный аудит: для каждой страницы считает слова, заголовки, формы,
// ищет плейсхолдеры ([LEGAL_, Lorem, TODO, «Заглушка», example.com).
// Цель: найти страницы, где пусто или остались заготовки.

const PAGES = [
  // NeoBrain — публичные
  { path: "/neobrain", name: "Главная" },
  { path: "/neobrain/about", name: "О нас" },
  { path: "/neobrain/agent", name: "Агент (лендинг)" },
  { path: "/neobrain/blog", name: "Блог" },
  { path: "/neobrain/chat", name: "Чат" },
  { path: "/neobrain/deploy", name: "Деплой (лендинг)" },
  { path: "/neobrain/examples", name: "Примеры" },
  { path: "/neobrain/faq", name: "FAQ" },
  { path: "/neobrain/forgot-password", name: "Забыли пароль" },
  { path: "/neobrain/guides/first-apk", name: "Гайд APK" },
  { path: "/neobrain/learn", name: "Обучение" },
  { path: "/neobrain/login", name: "Логин" },
  { path: "/neobrain/plans", name: "Тарифы" },
  { path: "/neobrain/reset-password", name: "Сброс пароля" },
  { path: "/neobrain/seo-tools", name: "SEO-инструменты" },
  { path: "/neobrain/uslugi", name: "Услуги" },
  { path: "/neobrain/vk-app", name: "VK Mini App", minWords: 10 }, // iframe для VK: компактный кабинет, не лендинг
  { path: "/neobrain/privacy", name: "Политика" },
  { path: "/neobrain/oferta", name: "Оферта" },
  { path: "/neobrain/refund", name: "Возврат" },
  { path: "/neobrain/requisites", name: "Реквизиты" },
  // NeoBrain — юр. (важно: плейсхолдеры [LEGAL_])
  // 5mb2
  { path: "/games", name: "5mb2: главная" },
  { path: "/games/catalog", name: "5mb2: каталог" },
  { path: "/games/releases", name: "5mb2: релизы" },
  { path: "/games/blog", name: "5mb2: блог" },
  { path: "/games/about", name: "5mb2: о проекте" },
  { path: "/games/oferta", name: "5mb2: оферта" },
  { path: "/games/terms", name: "5mb2: соглашение" },
  { path: "/games/privacy", name: "5mb2: конфиденциальность" },
  { path: "/games/credits", name: "5mb2: кредиты" },
  { path: "/games/requisites", name: "5mb2: реквизиты" },
];

const PLACEHOLDER_PATTERNS = [
  { name: "[LEGAL_", re: /\[LEGAL_[A-Z_]+\]/ },
  { name: "Lorem ipsum", re: /lorem\s+ipsum/i },
  { name: "TODO", re: /\bTODO\b/ },
  { name: "FIXME", re: /\bFIXME\b/ },
  { name: "Заглушка", re: /заглушк[а-я]*/i },
  // placeholder/example.com убраны: ловят HTML-атрибуты <input placeholder> и CSS-классы
  // .guide-video-placeholder. Реальные проблемы — только видимый текст.
  { name: "Скоро", re: /\bскоро\b/i },
  { name: "xxx", re: /\bxxx+\b/i },
  { name: "…", re: /…{2,}/ },
];

test("контентный аудит всех страниц", async ({ page }) => {
  const results: any[] = [];
  for (const p of PAGES) {
    const found: string[] = [];
    let words = 0, h1 = 0, h2 = 0, pCount = 0, liCount = 0, imgCount = 0, formCount = 0;
    let title = "";

    try {
      const resp = await page.goto(p.path, { waitUntil: "domcontentloaded", timeout: 15000 });
      if (!resp || resp.status() >= 400) {
        results.push({ path: p.path, name: p.name, status: resp?.status() || 0, error: "HTTP " + (resp?.status() || 0) });
        continue;
      }
      // Ждём немного для JS-рендера
      await page.waitForTimeout(300);

      title = (await page.title().catch(() => "")) || "";
      const bodyText = (await page.locator("body").innerText().catch(() => "")) || "";
      words = bodyText.trim().split(/\s+/).filter((w: string) => w.length > 1).length;
      h1 = await page.locator("h1").count();
      h2 = await page.locator("h2").count();
      pCount = await page.locator("p").count();
      liCount = await page.locator("li").count();
      imgCount = await page.locator("img").count();
      formCount = await page.locator("form").count();

      // Ищем плейсхолдеры ТОЛЬКО в видимом тексте (innerText).
      // page.content() включает <script> и JSON — ложные срабатывания
      // (например, «Mock (тестовая заглушка)» в window.CHAT_SETTINGS).
      for (const pat of PLACEHOLDER_PATTERNS) {
        if (pat.re.test(bodyText)) {
          found.push(pat.name);
        }
      }

      const minWords = (p as any).minWords || 80;
      const isBad = words < minWords || h1 === 0 || found.length > 0;
      results.push({
        path: p.path,
        name: p.name,
        status: resp.status(),
        words,
        h1, h2, pCount, liCount, imgCount, formCount,
        placeholders: found,
        title,
        bad: isBad,
      });
    } catch (e: any) {
      results.push({ path: p.path, name: p.name, error: (e.message || "").slice(0, 150) });
    }
  }

  const shotDir = path.join(__dirname, "..", "test-results", "content");
  if (!fs.existsSync(shotDir)) fs.mkdirSync(shotDir, { recursive: true });
  fs.writeFileSync(path.join(shotDir, "content.json"), JSON.stringify(results, null, 2));

  // Красивый вывод
  console.log("\n=== КОНТЕНТНЫЙ АУДИТ ===");
  console.log("Name".padEnd(28) + " | " + "words".padStart(6) + " | " + "h1".padStart(3) + " | " + "h2".padStart(3) + " | " + "p".padStart(4) + " | " + "li".padStart(4) + " | " + "img".padStart(4) + " | " + "form".padStart(5) + " | placeholders");
  console.log("-".repeat(110));
  for (const r of results) {
    if (r.error) {
      console.log(`${r.name.padEnd(28)} | ERROR: ${r.error}`);
      continue;
    }
    const icon = r.bad ? "❌" : "✅";
    console.log(
      `${icon} ${r.name.padEnd(26)} | ${String(r.words).padStart(6)} | ${String(r.h1).padStart(3)} | ${String(r.h2).padStart(3)} | ${String(r.pCount).padStart(4)} | ${String(r.liCount).padStart(4)} | ${String(r.imgCount).padStart(4)} | ${String(r.formCount).padStart(5)} | ${r.placeholders.join(", ") || "—"}`
    );
  }

  // Сводка
  const bad = results.filter(r => r.bad);
  const empty = results.filter(r => !r.error && r.words < 80);
  const placeholders = results.filter(r => !r.error && r.placeholders.length > 0);
  console.log("\n=== СВОДКА ===");
  console.log(`Всего страниц: ${results.length}`);
  console.log(`Пустых (<80 слов): ${empty.length}`);
  console.log(`С плейсхолдерами: ${placeholders.length}`);
  console.log(`Проблемных: ${bad.length}`);

  if (bad.length > 0) {
    console.log("\n=== ПРОБЛЕМНЫЕ СТРАНИЦЫ ===");
    for (const r of bad) {
      console.log(`\n❌ ${r.name} (${r.path})`);
      const mw = (results.find(x => x.path === r.path) as any)?.minWords || 80;
      if (r.words < mw) console.log(`   мало слов: ${r.words} (min: ${mw})`);
      if (r.h1 === 0) console.log(`   нет <h1>`);
      if (r.placeholders.length) console.log(`   плейсхолдеры: ${r.placeholders.join(", ")}`);
    }
  }
});
