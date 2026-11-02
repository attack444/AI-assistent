// Стартовые шаблоны проектов. Это реальные файлы на диске: при создании
// проекта backend копирует каталог в SITES_ROOT/<projectId>, после чего IDE
// сразу видит дерево, а не пустую папку с заглушкой.
const fs = require("fs/promises");
const path = require("path");

const ROOT = path.join(__dirname, "data", "project-templates");
const TEMPLATES = {
  landing: {
    key: "landing",
    title: "Веб-приложение",
    description: "Готовая структура интерфейса, стили и быстрый старт в браузере.",
    tags: ["HTML", "CSS", "JavaScript"],
    type: "static",
  },
  "python-api": {
    key: "python-api",
    title: "API на Python",
    description: "Маршруты, валидация данных и основа для серверного приложения.",
    tags: ["Python", "FastAPI"],
    type: "static",
  },
  automation: {
    key: "automation",
    title: "Скрипт автоматизации",
    description: "Минимальное окружение для обработки файлов и повторяющихся задач.",
    tags: ["Python", "Script"],
    type: "static",
  },
};

function list() {
  return Object.values(TEMPLATES).map((t) => ({ ...t }));
}
function get(key) {
  return TEMPLATES[String(key || "")] || null;
}

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) await copyDir(from, to);
    else if (entry.isFile()) await fs.copyFile(from, to);
  }
}

async function apply(key, dest) {
  const tpl = get(key);
  if (!tpl) throw new Error("неизвестный шаблон проекта");
  const src = path.join(ROOT, tpl.key);
  await copyDir(src, dest);
  return tpl;
}

module.exports = { list, get, apply, ROOT };
