#!/usr/bin/env node
// =============================================================================
//  Массовое наполнение уроков через LLM (DeepSeek/Claude).
//
//  Что делает:
//    1. Читает тонкие уроки (< 100 слов) из БД
//    2. Формирует промпт для каждого урока
//    3. Отправляет в llm-gateway (DeepSeek по умолчанию)
//    4. Парсит ответ и обновляет content в БД
//    5. Сохраняет бэкап старого контента в /tmp/lesson-backups/
//
//  Запуск:
//    node scripts/enrich-lessons.js                    # все тонкие уроки
//    node scripts/enrich-lessons.js --limit=5          # только первые 5
//    node scripts/enrich-lessons.js --dry-run          # показать промпты без отправки
//    node scripts/enrich-lessons.js --slug=todo-html   # конкретный урок
//    node scripts/enrich-lessons.js --min-words=100    # порог тонкости
// =============================================================================

const { PrismaClient } = require("@prisma/client");
const fs = require("fs");
const path = require("path");

const prisma = new PrismaClient();

const GATEWAY_URL = process.env.LLM_GATEWAY_URL || "http://neobrain-gateway:8090";
const GATEWAY_TOKEN = process.env.GATEWAY_AUTH_TOKEN || "";
const GATEWAY_MODEL = process.env.ENRICH_MODEL || "deepseek-chat";

const args = process.argv.slice(2);
const getArg = (name, def = null) => {
  const found = args.find((a) => a.startsWith("--" + name + "="));
  return found ? found.split("=")[1] : def;
};
const hasFlag = (name) => args.includes("--" + name);

const LIMIT = Number(getArg("limit", 0)) || 0;
const MIN_WORDS = Number(getArg("min-words", 100)) || 100;
const SPECIFIC_SLUG = getArg("slug", null);
const DRY_RUN = hasFlag("dry-run");
const TARGET_WORDS = Number(getArg("target-words", 280)) || 280;

function countWords(text) {
  return (text || "").split(/\s+/).filter(Boolean).length;
}

function buildPrompt(lesson, currentWords) {
  const kind = lesson.kind === "project" ? "проектный шаг" : "урок";
  const guideBlock = lesson.mentorGuide
    ? "\nПедагогическая заметка (ориентир, не копируй дословно):\n" + lesson.mentorGuide + "\n"
    : "";

  const codeBlockHint = "```js / ```html / ```python";

  const lines = [
    "Ты — автор курса программирования для начинающих на русском языке.",
    "",
    "Курс: «" + lesson.course.title + "» (track: " + lesson.course.track + ").",
    "Тип материала: " + kind + ".",
    "Название: «" + lesson.title + "».",
    guideBlock,
    "Текущий контент (" + currentWords + " слов):",
    "---",
    lesson.content,
    "---",
    "",
    "Расширь этот материал до " + TARGET_WORDS + "–" + (TARGET_WORDS + 80) + " слов. Сохрани существующие разделы и стиль (дружелюбный, по делу, с примерами кода). Обязательно добавь:",
    "",
    "1. Короткое введение (2-3 предложения): зачем это нужно, где пригодится.",
    "2. Подробное объяснение с 1-2 блоками кода (" + codeBlockHint + " — по теме).",
    "3. Разбор 1-2 типичных ошибок новичков в этой теме.",
    "4. 3 вопроса для самопроверки (без ответов, просто список).",
    "5. Одну ссылку на смежный урок курса (в формате [текст](/neobrain/learn/" + lesson.course.slug + "/<slug>)).",
    "",
    "Формат ответа: только markdown, без преамбулы. Начинай сразу с заголовка первого уровня с названием урока.",
    "",
    "Важно: не выдумывай факты о курсе, коде и API. Если сомневаешься — пиши общие принципы.",
  ];
  return lines.join("\n");
}

async function callGateway(prompt) {
  if (!GATEWAY_TOKEN) {
    throw new Error("GATEWAY_AUTH_TOKEN не задан");
  }
  const resp = await fetch(GATEWAY_URL + "/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": "Bearer " + GATEWAY_TOKEN,
    },
    body: JSON.stringify({
      model: GATEWAY_MODEL,
      messages: [
        { role: "system", content: "Ты опытный методист и автор технических курсов. Отвечай только markdown-контентом." },
        { role: "user", content: prompt },
      ],
      temperature: 0.7,
    }),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error("Gateway " + resp.status + ": " + text.slice(0, 200));
  }
  const data = await resp.json();
  if (typeof data.text === "string") return data.text;
  if (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) {
    return data.choices[0].message.content;
  }
  if (typeof data.content === "string") return data.content;
  throw new Error("Не смог извлечь текст из ответа: " + JSON.stringify(data).slice(0, 200));
}

async function main() {
  console.log("=== Наполнение уроков через LLM ===");
  console.log("Gateway: " + GATEWAY_URL);
  console.log("Model:   " + GATEWAY_MODEL);
  console.log("Min words: " + MIN_WORDS + ", target: " + TARGET_WORDS);
  console.log("Dry run: " + (DRY_RUN ? "ДА" : "нет") + "\n");

  const where = SPECIFIC_SLUG ? { slug: SPECIFIC_SLUG } : {};
  let lessons = await prisma.lesson.findMany({
    where,
    select: {
      id: true, slug: true, title: true, content: true, kind: true, mentorGuide: true,
      course: { select: { slug: true, title: true, track: true } },
    },
    orderBy: [{ courseId: "asc" }, { sortOrder: "asc" }],
  });

  lessons = lessons.filter((l) => countWords(l.content) < MIN_WORDS);
  if (LIMIT > 0) lessons = lessons.slice(0, LIMIT);

  if (!lessons.length) {
    console.log("Нет уроков для обработки. Выхожу.");
    process.exit(0);
  }

  console.log("К обработке: " + lessons.length + " уроков\n");

  const backupDir = "/tmp/lesson-backups";
  fs.mkdirSync(backupDir, { recursive: true });

  let ok = 0, failed = 0;

  for (let i = 0; i < lessons.length; i++) {
    const l = lessons[i];
    const before = countWords(l.content);
    console.log("[" + (i + 1) + "/" + lessons.length + "] " + l.course.slug + "/" + l.slug + " (" + before + " слов) — " + l.title);

    const prompt = buildPrompt(l, before);

    if (DRY_RUN) {
      console.log("  → DRY RUN: промпт (первые 400 символов):");
      console.log("  " + prompt.slice(0, 400).replace(/\n/g, "\n  "));
      console.log("  ...\n");
      continue;
    }

    try {
      const enriched = await callGateway(prompt);
      const after = countWords(enriched);
      if (after < MIN_WORDS) {
        console.log("  ⚠️  Ответ слишком короткий (" + after + " слов), пропускаю");
        failed++;
        continue;
      }

      fs.writeFileSync(path.join(backupDir, l.slug + ".before.md"), l.content);

      await prisma.lesson.update({
        where: { id: l.id },
        data: { content: enriched },
      });

      fs.writeFileSync(path.join(backupDir, l.slug + ".after.md"), enriched);
      console.log("  ✅ " + before + " → " + after + " слов\n");
      ok++;

      await new Promise((r) => setTimeout(r, 800));
    } catch (err) {
      console.log("  ❌ ошибка: " + err.message + "\n");
      failed++;
    }
  }

  console.log("=== Готово ===");
  console.log("Успешно: " + ok);
  console.log("Ошибок:  " + failed);
  console.log("Бэкапы:  " + backupDir);
  process.exit(0);
}

main().catch((e) => {
  console.error("Fatal:", e);
  process.exit(1);
});
