// =============================================================================
//  ГЕНЕРАЦИЯ ЦЕЛОГО САЙТА ПО ОПИСАНИЮ (П.3).
//
//  Пользователь пишет «сделай сайт-визитку для кофейни» — модель возвращает
//  готовый статический сайт (index.html + css/js) в виде JSON-мапы файлов,
//  сервис пишет их в папку проекта (SITES_ROOT/<projectId>) и ставит деплой
//  тем же пайплайном, что и ручную сборку (worker, source:"local":
//  watermark → code_validator → sandbox-контейнер).
//
//  Контракт с моделью (надёжный): строго JSON без markdown-обёртки
//    { "name": "…", "files": { "index.html": "…", "css/style.css": "…" } }
//  Все ключи files — относительные пути внутри сайта; index.html обязателен.
//
//  Безопасность:
//   - только СВОИ проекты (ownerId);
//   - safeJoin() не даёт выйти за пределы папки проекта (path traversal);
//   - белый список текстовых расширений, лимиты на размер/количество файлов;
//   - произвольного кода тут нет: сайт статический, а финальную проверку
//     и изоляцию делает worker (code_validator + песочница).
// =============================================================================
const fs = require("fs/promises");
const path = require("path");
const { z } = require("zod");
const prisma = require("../db");
const { addJob } = require("../queue");
const config = require("../config");
const llm = require("../llm");
const { validateCode } = require("../code_validator");
const gitUtils = require("../utils/git");
const { safeJoin, safeJoinReal } = require("../utils/safePath");

const generateSchema = z.object({
  description: z.string().min(3, "опиши сайт хотя бы в паре слов").max(4000),
  name: z.string().min(1).max(120).optional(),
});

// --- лимиты: статический сайт, сгенерированный моделью ----------------------
const MAX_FILES = 25;
const MAX_FILE_BYTES = 400 * 1024; // 400 КБ на файл — щедро для статики
const MAX_TOTAL_BYTES = 3 * 1024 * 1024; // 3 МБ суммарно

// Только текстовые файлы — бинарные (png/jpg) модель не генерирует корректно.
const ALLOWED_EXT = new Set([
  ".html", ".htm", ".css", ".js", ".mjs", ".json",
  ".svg", ".txt", ".xml", ".webmanifest", ".map",
]);

// Гарантирует, что итоговый путь остаётся внутри root (защита от path traversal
// и выхода через symlink). safeJoin/safeJoinReal — в ../utils/safePath.
function validateAndCollectFiles(rawFiles) {
  const files = [];
  let total = 0;
  for (const [relRaw, content] of Object.entries(rawFiles || {})) {
    if (typeof content !== "string") continue;
    const rel = relRaw.trim().replace(/\\/g, "/");
    if (!rel) continue;
    if (rel.startsWith("/") || rel.includes("..") || path.posix.isAbsolute(rel)) {
      throw new Error(`недопустимый путь в файле сайта: ${rel}`);
    }
    const ext = path.posix.extname(rel).toLowerCase();
    if (!ALLOWED_EXT.has(ext)) {
      throw new Error(`недопустимое расширение файла: ${rel} (только текстовые: html/css/js/json/svg/xml)`);
    }
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > MAX_FILE_BYTES) {
      throw new Error(`файл слишком большой: ${rel} (${bytes} Б > ${MAX_FILE_BYTES} Б)`);
    }
    total += bytes;
    if (total > MAX_TOTAL_BYTES) {
      throw new Error(`суммарный размер сгенерированного сайта превышает лимит`);
    }
    files.push({ rel, content });
  }
  if (files.length > MAX_FILES) throw new Error(`слишком много файлов: ${files.length}`);
  if (files.length === 0) throw new Error("модель не вернула файлы сайта");
  const hasIndex = files.some((f) => /^index\.html?$/i.test(f.rel));
  if (!hasIndex) throw new Error("в сгенерированном сайте нет index.html");
  return files;
}

// Извлекает JSON из ответа модели: прямой parse → ```json-блок → срез {…}.
// Модели часто оборачивают JSON в markdown-фенс или добавляют пояснения.
function extractJson(text) {
  const t = String(text || "").trim();
  if (!t) throw new Error("модель вернула пустой ответ");
  try {
    return JSON.parse(t);
  } catch { /* ниже — запасные варианты */ }

  const fence = t.match(/```(?:json)?\s*\n?([\s\S]*?)```/i);
  if (fence) {
    try {
      return JSON.parse(fence[1].trim());
    } catch { /* пробуем следующий вариант */ }
  }

  const first = t.indexOf("{");
  const last = t.lastIndexOf("}");
  if (first >= 0 && last > first) {
    try {
      return JSON.parse(t.slice(first, last + 1));
    } catch { /* нет валидного JSON */ }
  }
  throw new Error("модель не вернула корректный JSON с файлами сайта");
}

// Системный промпт: заставляем модель вернуть СТРОГО JSON-мапу файлов.
// Промпт «настроен» на витринные демо (Block D.1): реалистичный контент,
// современный дизайн, OG-теги, локальные пути галереи, аналитика-пиксель.
function buildMessages(description, mode) {
  if (mode === "compact") {
    const compactSystem = [
      "Ты — генератор компактного одностраничного сайта для малого бизнеса.",
      "Верни СТРОГО JSON без markdown:",
      '{"name":"Название","files":{"index.html":"...полный HTML..."}}',
      "Только ОДИН файл index.html. Стили и JS — инлайном в <style> и <script>.",
      "Требования: русский язык, реальные тексты без lorem ipsum и заглушек, адаптив от 390px, семантический HTML5, <html lang=\"ru\">, title, meta description, Open Graph, Schema.org LocalBusiness.",
      "Секции: шапка, hero с оффером и кнопкой, 3 преимущества, услуги/цены, 2 отзыва, контакты с формой (фронт), футер.",
      "Не используй внешние картинки, шрифты и CDN. Визуал — CSS-градиенты, inline SVG, эмодзи.",
      "КРИТИЧНО: весь index.html не больше 12 КБ. Пиши компактно, без длинных FAQ и повторов.",
      "Обязательно закрой </body> и </html>. Никаких многоточий, TODO и комментариев-заглушек.",
    ].join("\n");
    return [
      { role: "system", content: compactSystem },
      { role: "user", content: `Создай компактный сайт. Ниша и описание: ${description}` },
    ];
  }
  const system = [
    "Ты — генератор премиальных одностраничных сайтов-визиток для малого бизнеса. По описанию ниши создай ЦЕЛЫЙ сайт, достойный портфолио: реалистичный контент на русском, современный адаптивный дизайн, без внешних зависимостей.",
    "",
    "КРАЙНЕ ВАЖНО — ЛАКОНИЧНОСТЬ: весь JSON-ответ не должен превышать ~14 КБ (≈5000 токенов), иначе он будет обрезан и сайт не соберётся. Пиши СЖАТО: короткие абзацы и заголовки, без повторов и воды, компактный CSS (переиспользуй классы, не дублируй блоки стилей), минимальные, но выразительные стили. Богатство контента достигай конкретикой, а не объёмом текста. «Компактно» значит «без лишнего объёма», но НЕ «сокращённо/с пропусками» — каждый файл обязан быть ПОЛНЫМ рабочим кодом.",
    "",
    "ЗАПРЕЩЕНО — ПЛЕЙСХОЛДЕРЫ И ЗАГЛУШКИ: НИКОГДА не вставляй в HTML/CSS/JS никаких пропусков и многоточий: ни «...», ни «/* ... компактно ... */», ни «/* … */», ни «// …», ни «<!-- … -->», ни «и т.д.», ни «остальное аналогично», ни «здесь будет …», ни «вставьте …», ни «допишите …», ни lorem ipsum, ни TODO, ни «заглушка/placeholder». Каждый файл (index.html, css/style.css, js/app.js) — ПОЛНЫЙ рабочий код без единого пропуска: все секции, все стили, весь JS целиком. Если места не хватает — сокращай формулировки контента, но код файла всегда полный. Файл с любым из этих маркеров будет забракован автоматической проверкой, и сайт НЕ задеплоится.",
    "",
    "СТРУКТУРА ФАЙЛОВ:",
    "- index.html + css/style.css + js/app.js (стили и скрипты ОТДЕЛЬНЫМИ файлами, не инлайн).",
    "- Семантический HTML5, <html lang=\"ru\">.",
    "",
    "СЕКЦИИ (всё на русском, реалистично, с конкретикой, без «Lorem ipsum»):",
    "1. Шапка: логотип (текст), навигация по якорям, CTA-кнопка.",
    '2. Hero: заголовок-оффер, подзаголовок, 2-3 преимущества, CTA «Создать такой же сайт →» (ссылка https://neobrain.site/neobrain/chat?utm_source=demo&utm_medium=hero&utm_campaign=showcase, target="_blank").',
    "3. «О нас / Почему мы»: 3-4 карточки с фактами и цифрами.",
    "4. Услуги/прайс: карточки или таблица с реальными ценами в рублях.",
    "5. Галерея работ: 4-6 фото, по клику открывается лайтбокс.",
    "6. Отзывы: 2-3, с именами клиентов.",
    "7. Контакты: адрес, телефон, часы работы, форма заявки (только фронтовая — сообщение об отправке, без бэкенда).",
    "8. Подвал: копирайт.",
    "",
    "ДИЗАЙН:",
    "- Современный, адаптивный (мобильное меню-бургер), CSS-переменные, аккуратные отступы.",
    "- Системный шрифт (без внешних шрифтов/CDN), иконки — inline SVG или эмодзи.",
    "- Лёгкие анимации появления секций при скролле и hover-эффекты.",
    "- Стильная цветовая палитра под нишу (не «гаражная»).",
    "",
    "ИЗОБРАЖЕНИЯ — ВАЖНО:",
    "- НЕ используй внешние URL картинок (Unsplash/Pexels/CDN) — они недоступны.",
    "- Hero-фон и декоративные плейсхолдеры делай через CSS-градиенты и inline SVG.",
    '- Фото галереи — строго через <img src="images/1.jpg"> … <img src="images/6.jpg"> (латинские пути, только числа 1..6), у каждого img атрибуты alt и data-caption. Файлы подложим позже, пути менять не нужно.',
    "",
    "OG/SEO:",
    '- <meta name="description"> и Open Graph: og:type=website, og:site_name=Neobrain.site, og:title, og:description, og:image="og-cover.jpg", og:image:width=1200, og:image:height=630, twitter:card=summary_large_image.',
    "- Schema.org JSON-LD типа LocalBusiness (подбери под нишу), в url/image используй ОТНОСИТЕЛЬНЫЕ значения (без домена).",
    "",
    "АНАЛИТИКА (в js/app.js, обязательно):",
    "Скопируй ТОЧНО этот самовызывающийся код и вызови его после DOMContentLoaded:",
    "(function(){var T='https://neobrain.site/api/track?event=';var s='direct';try{s=(new URLSearchParams(location.search).get('utm_source')||'direct').slice(0,32);}catch(e){}function hit(ev){try{new Image().src=T+encodeURIComponent(ev)+'&source='+encodeURIComponent(s);}catch(e){}}hit('visit_demo');document.addEventListener('click',function(e){var a=e.target&&e.target.closest?e.target.closest('a[href*=\"neobrain.site\"]'):null;if(!a)return;var h=a.getAttribute('href')||'';if(h.indexOf('/neobrain/chat')!==-1)hit('click_create');});})();",
    "",
    "ФОРМА: без бэкенда — при сабмите покажи «Заявка отправлена!» и очисти поля (никаких fetch/ajax).",
    "",
    "ОГРАНИЧЕНИЯ: не больше 6 файлов, суммарный JSON-ответ до ~14 КБ (критично!). index.html ~5-7 КБ, css/style.css ~3-4 КБ, js/app.js ~1.5-2.5 КБ. Не добавляй длинные FAQ и повторяющиеся секции. Не превышай — длинный ответ будет обрезан и сайт потеряется.",
    "",
    "Верни ТОЛЬКО JSON без markdown-обёртки и без пояснений, строго такого вида:",
    '{"name":"Название сайта","files":{"index.html":"…полный HTML…","css/style.css":"…CSS…","js/app.js":"…JS…"}}',
    "Все ключи files — относительные пути внутри сайта (без / в начале и без ../). index.html обязателен.",
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: `Создай сайт-визитку. Опиши нишу: ${description}` },
  ];
}


// Модель просит images/1.jpg…images/6.jpg, но бинарные файлы не генерирует.
// Подкладываем лёгкие SVG-заглушки и меняем расширение, чтобы галерея не была битой.
function addPlaceholderImages(files) {
  const idx = files.findIndex((f) => /^index\.html$/i.test(f.rel));
  if (idx === -1) return files;
  const nums = new Set();
  for (const m of files[idx].content.matchAll(/images\/([1-6])\.(?:jpe?g|png)/gi)) nums.add(m[1]);
  if (!nums.size) return files;
  files[idx].content = files[idx].content.replace(/images\/([1-6])\.(?:jpe?g|png)/gi, "images/$1.svg");
  const room = Math.max(0, MAX_FILES - files.length);
  [...nums].slice(0, room).forEach((n) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6366f1"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs>
<rect width="1200" height="800" fill="url(#g)"/><rect x="60" y="60" width="1080" height="680" rx="28" fill="#0f172a" opacity=".18"/>
<text x="600" y="380" text-anchor="middle" fill="#fff" font-family="Arial,sans-serif" font-size="52" font-weight="700">Фото ${n}</text>
<text x="600" y="440" text-anchor="middle" fill="#e2e8f0" font-family="Arial,sans-serif" font-size="26">замените на реальное изображение</text></svg>`;
    files.push({ rel: "images/" + n + ".svg", content: svg });
  });
  return files;
}

// Компактная модель иногда ссылается на js/app.js, но не создаёт его.
// Тогда .reveal остаётся opacity:0, и сайт выглядит пустым. Подкладываем
// минимальный runtime и аварийное раскрытие блоков.
function ensureRuntime(files) {
  const htmlFile = files.find((f) => /^index\.html$/i.test(f.rel));
  if (!htmlFile) return files;
  const hasAppJs = files.some((f) => /^js\/app\.js$/i.test(f.rel));
  const refsAppJs = /<script[^>]+src=["'](?:\/)?js\/app\.js["']/i.test(htmlFile.content);
  if (refsAppJs && !hasAppJs) {
    files.push({
      rel: "js/app.js",
      content: `(function(){
  function reveal(){ document.querySelectorAll(".reveal").forEach(function(el){ el.classList.add("visible"); }); }
  document.addEventListener("DOMContentLoaded", function(){
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function(es){ es.forEach(function(e){ if(e.isIntersecting){ e.target.classList.add("visible"); io.unobserve(e.target); } }); }, {threshold:.08});
      document.querySelectorAll(".reveal").forEach(function(el){ io.observe(el); });
    } else { reveal(); }
    var b = document.querySelector("#burger,.burger");
    var nav = document.querySelector("#nav,.nav");
    if (b && nav) b.addEventListener("click", function(){ nav.classList.toggle("open"); b.setAttribute("aria-expanded", nav.classList.contains("open")); });
    setTimeout(reveal, 1200);
  });
})();`
    });
  }
  // Аварийное раскрытие: даже если JS не загрузился, контент не остаётся невидимым.
  if (/<\/body>/i.test(htmlFile.content)) {
    htmlFile.content = htmlFile.content.replace(/<\/body>/i,
      '<script>setTimeout(function(){document.querySelectorAll(".reveal").forEach(function(e){e.classList.add("visible")});},900);</script>\n</body>');
  }
  return files;
}

// Проверка, что ответ модели не обрезан: иначе worker справедливо
// забракует HTML с незакрытыми тегами, а клиент получит битый черновик.
function assertCompleteHtml(files) {
  const html = files.find((f) => /^index\.html$/i.test(f.rel));
  if (!html) throw new Error("в сайте нет index.html");
  const h = html.content;
  if (!/<\/body\s*>/i.test(h) || !/<\/html\s*>/i.test(h)) {
    throw new Error("HTML обрезан: нет закрывающих </body> и </html>");
  }
  if (/<!--[^>]*$/.test(h)) throw new Error("HTML обрезан внутри комментария");
}

function injectErrorTracker(files, projectId) {
  const trackerScript = `
<script>
window.addEventListener('error', function(e) {
  fetch('https://neobrain.site/api/track-error/${projectId}', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ 
      message: e.message, 
      stack: e.error ? e.error.stack : null, 
      url: window.location.href, 
      userAgent: navigator.userAgent 
    })
  }).catch(function(){});
});
</script>
`;
  const idx = files.findIndex(f => f.rel === 'index.html');
  if (idx !== -1) {
    let html = files[idx].content;
    // Вставляем перед закрывающим </body> или в конец, если его нет
    if (html.includes('</body>')) {
      html = html.replace('</body>', trackerScript + '</body>');
    } else {
      html += trackerScript;
    }
    files[idx].content = html;
  }
  return files;
}

async function generate(req, res) {
  const { description, name: requestedName } = req.body;
  const mode = req.body && req.body.mode === "compact" ? "compact" : "full";
  const userId = req.user.id;
  const project = await prisma.project.findFirst({ where: { id: req.params.id, ownerId: req.projectOwnerId } });
  if (!project) return res.status(404).json({ error: "проект не найден" });

  const MAX_ATTEMPTS = 2;
  let messages = buildMessages(description, mode);
  let parsed = null;
  let files = null;
  let lastResult = null;
  let lastError = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    lastResult = await llm.complete({
      taskType: "site-generate",
      messages,
      userId,
      projectId: project.id,
    });

    try {
      parsed = extractJson(lastResult.text);
    } catch (err) {
      lastError = "JSON: " + err.message;
      if (attempt < MAX_ATTEMPTS) {
        messages.push({ role: "assistant", content: lastResult.text });
        messages.push({ role: "user", content: "Твой ответ не парсится как JSON: " + err.message + ". Верни ТОЛЬКО чистый JSON без markdown-обёртки и без пояснений." });
      }
      continue;
    }

    try {
      files = validateAndCollectFiles(parsed.files);
      assertCompleteHtml(files);
      files = addPlaceholderImages(files);
      files = ensureRuntime(files);
      files = injectErrorTracker(files, project.id); // Inject window.onerror tracker
    } catch (err) {
      lastError = "структура: " + err.message;
      if (attempt < MAX_ATTEMPTS) {
        messages.push({ role: "assistant", content: lastResult.text });
        messages.push({ role: "user", content: "Нарушена структура ответа: " + err.message + ". Верни JSON заново КОРОЧЕ, обязательно закрой все теги в index.html." });
      }
      continue;
    }

    const v = validateCode(files);
    if (!v.ok) {
      lastError = "код: " + v.errors.slice(0, 3).join("; ");
      if (attempt < MAX_ATTEMPTS) {
        messages.push({ role: "assistant", content: lastResult.text });
        messages.push({ role: "user", content: "Код содержит ошибки: " + v.errors.join("; ") + ". Верни ПОЛНЫЙ JSON заново, но КОРОЧЕ: сократи тексты и CSS, обязательно закрой </body> и </html>. Никаких плейсхолдеров." });
      }
      continue;
    }

    lastError = null;
    break;
  }

  if (!files || lastError) {
    return res.status(502).json({
      error: "модель не смогла сгенерировать валидный сайт за " + MAX_ATTEMPTS + " попытки: " + (lastError || "unknown"),
      model: lastResult ? lastResult.model : null,
      costRub: lastResult ? lastResult.costRub : 0,
      attempts: MAX_ATTEMPTS,
    });
  }

  const result = lastResult;

  // --- пишем файлы в папку проекта (worker дальше сделает деплой) -------------
  const projectDir = path.join(config.sitesRoot, project.id);
  // Перезаписываем проект целиком: старое содержимое больше неактуально.
  await fs.rm(projectDir, { recursive: true, force: true }).catch(() => {});
  await fs.mkdir(projectDir, { recursive: true });
  for (const f of files) {
    const target = await safeJoinReal(projectDir, f.rel);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, f.content, "utf8");
  }

  // Инициализируем Git (если ещё нет) и делаем первый коммит
  await gitUtils.ensureGitRepo(projectDir).catch(err => console.error("[site-gen] git init error:", err.message));

  // Название проекта: явное из запроса > предложенное моделью > дефолт.
  const name =
    (requestedName && requestedName.trim()) ||
    (typeof parsed.name === "string" && parsed.name.trim().slice(0, 120)) ||
    project.name;
  await prisma.project.update({
    where: { id: project.id },
    data: { name, status: "deploying", lastError: null },
  });

  const taskId = await addJob("deploy", { projectId: project.id, source: "local" });
  res.json({
    ok: true,
    task_id: taskId,
    queue: "deploy",
    source: "local",
    name,
    files: files.map((f) => f.rel),
    previewUrl: "/p/" + project.id + "/",
    editorUrl: "/neobrain/chat?project=" + project.id,
    model: result.model,
    costRub: result.costRub,
  });
}

module.exports = {
  generate,
  generateSchema,
  // Для unit-тестов чистых преобразований; наружу через API не отдаётся.
  __test: {
    validateAndCollectFiles,
    extractJson,
    buildMessages,
    addPlaceholderImages,
    ensureRuntime,
    assertCompleteHtml,
    injectErrorTracker,
  },
};
