// =============================================================================
//  Проверка «задача реально изменила файлы проекта» (п. 1.1 плана AI IDE).
//
//  Зачем: агент мог ответить «Готово, создал файл» текстом, не вызвав
//  инструменты (или вызов упал), и пользователь видел успех без изменений.
//  Теперь сервер снимает хеши файлов ДО и ПОСЛЕ задачи и сравнивает.
//
//  Снимок — хеши содержимого, а не mtime: перезапись теми же байтами не
//  считается изменением, а `touch` без правки — тоже.
//  Служебные каталоги (.git, node_modules, ...) исключены.
// =============================================================================
const fsp = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "build",
  ".cache",
  ".screens",
  ".backups",
  ".zip-staging",
  ".restore",
  ".traffic",
  "__pycache__",
  ".venv",
  "venv",
]);
const MAX_FILES = 2000;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
// Больше этого — не читаем содержимое, а сравниваем size+mtime (дешево и
// достаточно: агент правит текстовые файлы, а не гигабайтные бинарники).
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;

// Снимок: Map<relativePath, signature>. Для небольших файлов signature —
// sha1(содержимое); для крупных/сверх бюджета — size+mtime.
async function snapshotProject(projectDir, { maxFiles = MAX_FILES } = {}) {
  const out = new Map();
  if (!projectDir) return out;
  let hashedBytes = 0;

  async function walk(current) {
    if (out.size >= maxFiles) return;
    const entries = await fsp.readdir(current, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (out.size >= maxFiles) return;
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const st = await fsp.stat(full).catch(() => null);
      if (!st || st.size > MAX_FILE_BYTES) continue;
      let signature = null;
      if (hashedBytes + st.size <= MAX_TOTAL_BYTES) {
        const buf = await fsp.readFile(full).catch(() => null);
        if (!buf) continue;
        hashedBytes += st.size;
        signature = crypto.createHash("sha1").update(buf).digest("hex");
      } else {
        signature = `mtime:${st.size}:${Math.floor(st.mtimeMs)}`;
      }
      const rel = path.relative(projectDir, full).split(path.sep).join("/");
      out.set(rel, signature);
    }
  }

  await walk(projectDir);
  return out;
}

// Сравнение снимков: что добавилось, изменилось, удалилось.
function diffProjectSnapshots(before, after) {
  const added = [];
  const modified = [];
  const removed = [];
  for (const [rel, hash] of after) {
    if (!before.has(rel)) added.push(rel);
    else if (before.get(rel) !== hash) modified.push(rel);
  }
  for (const rel of before.keys()) {
    if (!after.has(rel)) removed.push(rel);
  }
  added.sort();
  modified.sort();
  removed.sort();
  return {
    added,
    modified,
    removed,
    changedFiles: [...added, ...modified, ...removed],
    changed: added.length + modified.length + removed.length > 0,
  };
}

// «Задача просит изменить проект», а не «объясни/расскажи».
// Эвристика намеренно осторожная: лучше не показать предупреждение на
// нормальный ответ-объяснение, чем ругать агента за вопрос в чате IDE.
const QUESTION_START =
  /^\s*(что|как|почему|зачем|кто|где|когда|сколько|можно ли|объясни|расскажи|покажи|опиши|what|how|why|who|where|when|explain|describe|tell me)\b/i;
// Правка существующего — сама по себе означает изменение проекта.
const EDIT_ACTION =
  /(исправь|измени|обнови|удали|переименуй|отредактируй|почини|\bfix\b|\bupdate\b|\bdelete\b|\brename\b|\bedit\b|\bremove\b)/i;
// Создание требует ещё и намёка на артефакт: «напиши, что такое HTTP» —
// это объяснение, а «напиши функцию sum» — файл.
const CREATE_ACTION =
  /(создай|сделай|добавь|напиши|реализуй|сгенерируй|собери|\bcreate\b|\badd\b|\bwrite\b|\bbuild\b|\bgenerate\b|\bimplement\b)/i;
const ARTIFACT_HINT =
  /(файл|\bfile\b|\.(html?|css|js|mjs|json|md|py|csv|txt|yml|yaml|xml|ts|tsx|jsx|go|rb|php|sql|sh|env)\b|readme|скрипт|страниц|сайт|проект|приложени|компонент|модул|функци|форм|конфиг|таблиц|документ)/i;

function instructionExpectsChanges(instruction) {
  const text = String(instruction || "").trim();
  if (!text) return false;
  if (/\?\s*$/.test(text)) return false; // явный вопрос
  if (QUESTION_START.test(text)) return false; // «Объясни, как переименовать файлы»
  if (EDIT_ACTION.test(text)) return true;
  return CREATE_ACTION.test(text) && ARTIFACT_HINT.test(text);
}

// Вызывал ли агент запись (по трейсу задачи).
function wroteFilesInTrace(traceJson) {
  return Boolean(
    traceJson &&
      Array.isArray(traceJson.events) &&
      traceJson.events.some(
        (e) =>
          e.type === "tool_call" &&
          (e.tool === "write_file" || e.tool === "edit_file") &&
          e.ok
      )
  );
}

function incompleteReason(loopResult, wrote) {
  if (loopResult.stopReason === "max_iterations") return "агент исчерпал лимит шагов";
  if (loopResult.stopReason === "loop_detected") return "агент зациклился";
  if (wrote) return "записи не изменили содержимое файлов";
  return "модель ответила текстом, но не изменила файлы";
}

function incompleteNotice(reason) {
  return (
    `⚠️ Задача не завершена: ${reason}. ` +
    "Файлы проекта не изменились — переформулируйте задачу или повторите её."
  );
}

// Возвращает { applies, incomplete, changes, notice }.
// applies=false — проверять нечего (нет проекта/снимка).
async function evaluateFileChanges({ projectDir, beforeSnapshot, instruction, loopResult }) {
  if (!projectDir || !beforeSnapshot) {
    return { applies: false, incomplete: false, changes: null, notice: "" };
  }
  const afterSnapshot = await snapshotProject(projectDir);
  const changes = diffProjectSnapshots(beforeSnapshot, afterSnapshot);
  const wrote = wroteFilesInTrace(loopResult && loopResult.trace);
  const expectsChanges = instructionExpectsChanges(instruction) || wrote;
  const incomplete = expectsChanges && !changes.changed;
  return {
    applies: true,
    incomplete,
    changes,
    notice: incomplete ? incompleteNotice(incompleteReason(loopResult, wrote)) : "",
  };
}

// Информация о файле до/после записи — для события patch (п.1.4).
// signature — sha1 содержимого: по нему отличаем реальную правку от
// перезаписи теми же байтами.
async function readFileInfo(projectDir, relPath) {
  const root = path.resolve(projectDir);
  const full = path.resolve(root, String(relPath || ""));
  if (full !== root && !full.startsWith(root + path.sep)) {
    return { exists: false, size: 0, lines: 0, signature: null };
  }
  const st = await fsp.stat(full).catch(() => null);
  if (!st || !st.isFile()) return { exists: false, size: 0, lines: 0, signature: null };
  const buf = await fsp.readFile(full).catch(() => null);
  if (!buf) return { exists: true, size: st.size, lines: null, signature: null };
  let lines = 0;
  for (let i = 0; i < buf.length; i++) if (buf[i] === 10) lines++;
  if (buf.length > 0 && buf[buf.length - 1] !== 10) lines++;
  return {
    exists: true,
    size: st.size,
    lines,
    signature: crypto.createHash("sha1").update(buf).digest("hex"),
  };
}

// Компактное описание изменения файла для SSE-события patch.
function buildPatchEvent(pathRel, before, after) {
  const deltaLines =
    before.lines != null && after.lines != null ? after.lines - before.lines : null;
  return {
    type: "patch",
    path: pathRel,
    created: !before.exists && after.exists,
    beforeSize: before.size,
    afterSize: after.size,
    beforeLines: before.lines,
    afterLines: after.lines,
    deltaLines,
    sizeDelta: after.size - before.size,
  };
}

module.exports = {
  snapshotProject,
  diffProjectSnapshots,
  instructionExpectsChanges,
  evaluateFileChanges,
  readFileInfo,
  buildPatchEvent,
  SKIP_DIRS,
};
