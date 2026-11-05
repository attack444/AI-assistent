// =============================================================================
//  Безопасное склеивание путей в пределах root (защита от path traversal и
//  выхода через symlink).
//
//  Проблема:
//   1. "../../etc/passwd" — классический path traversal (перехватывается
//      проверкой префикса).
//   2. "subdir/link_out/file" где link_out — симлинк на "/etc" — обычная
//      проверка префикса НЕ сработает: путь лексически внутри root, но
//      физически ведёт наружу (escape через symlink).
//
//  Решение:
//   - safeJoin() — быстрая лексическая проверка (нормализация + префикс).
//   - safeJoinReal() — async; после лексической проверки идёт realpath() по
//     каждому уже существующему компоненту пути, и итоговый реальный путь
//     обязан остаться внутри реального root. Так symlink не вытащит наружу.
// =============================================================================
const fs = require("fs/promises");
const path = require("path");

// Лексическая проверка: target обязан быть root или лежать строго внутри.
// Возвращает target (normalize) или бросает Error со status=400.
// Секреты проекта не должны читаться/писаться через IDE, агента или
// push в GitHub. Это не замена .gitignore, а fail-closed на уровне API.
function isSensitivePath(relPath) {
  const parts = String(relPath || "").split(/[\\/]+/).filter(Boolean);
  const name = parts.length ? parts[parts.length - 1] : "";
  return (
    /^\.env($|\.)/i.test(name) ||
    /^\.npmrc$/i.test(name) ||
    /^\.git-credentials$/i.test(name) ||
    /\.(pem|key|p12|pfx)$/i.test(name) ||
    /^id_(rsa|ed25519|ecdsa)/i.test(name) ||
    /^secrets?(\.|$)/i.test(name)
  );
}

function safeJoin(root, relPath) {
  // .git — не пользовательский файл проекта. Запись/чтение .git/config через
  // редактор или агент — это RCE через hooks/fsmonitor, поэтому закрываем
  // на уровне общей проверки путей, а не только в UI.
  const parts = String(relPath || ".").split(/[\\/]+/);
  if (parts.some((p) => p.toLowerCase() === ".git")) {
    const err = new Error("доступ к .git запрещён");
    err.status = 400;
    throw err;
  }
  if (isSensitivePath(relPath)) {
    const err = new Error("доступ к файлу с секретами запрещён");
    err.status = 400;
    throw err;
  }
  const target = path.normalize(path.join(root, relPath || "."));
  if (target !== root && !target.startsWith(root + path.sep)) {
    const err = new Error("недопустимый путь");
    err.status = 400;
    throw err;
  }
  return target;
}

// Приводит абсолютный путь к нормальному виду без завершающего слеша
// (кроме корня).
function normAbs(p) {
  const n = path.normalize(p);
  return n.length > 1 ? n.replace(/[\\/]+$/, "") : n;
}

// Async-версия: проверяет и лексику, и реальные пути (против symlink).
// Проходит от root вниз по компонентам relPath; существующие части резолвит
// через realpath, чтобы "досье" не уходило за пределы root.
async function safeJoinReal(root, relPath) {
  const lexical = safeJoin(root, relPath);

  // реальный корень (root сам может быть symlink — берём его реальный путь)
  const realRoot = normAbs(await fs.realpath(root));

  // Строим проверяемый путь по частям: на каждом уровне realpath() уже
  // существующих директорий, чтобы поймать symlink-выход на любом уровне.
  const relParts = path
    .relative(root, lexical)
    .split(path.sep)
    .filter((p) => p && p !== "." && p !== "..");

  let cur = root;
  for (const part of relParts) {
    cur = path.join(cur, part);
    let realCur = null;
    try {
      realCur = normAbs(await fs.realpath(cur));
    } catch {
      // части пути ещё не существует (например, создаём новый файл/папку) —
      // проверим родителя (уже сделан на предыдущей итерации), эту часть
      // считаем лексически безопасной и идём дальше
      continue;
    }
    if (realCur !== realRoot && !realCur.startsWith(realRoot + path.sep)) {
      const err = new Error("путь выходит за пределы проекта (symlink)");
      err.status = 400;
      throw err;
    }
  }

  // Финальная проверка: если итоговый путь существует — его реальный вид
  // обязан остаться в realRoot (ловит symlink именно на последнем элементе).
  try {
    const realFinal = normAbs(await fs.realpath(lexical));
    if (realFinal !== realRoot && !realFinal.startsWith(realRoot + path.sep)) {
      const err = new Error("путь выходит за пределы проекта (symlink)");
      err.status = 400;
      throw err;
    }
  } catch (err) {
    if (err.status) throw err; // наша ошибка — пробрасываем
    // ENOENT — файл ещё не создан, допустимо; прочие ошибки игнорируем
    // (например, EACCES на часть пути — реальная ФС разберётся позже)
  }

  return lexical;
}

module.exports = { safeJoin, safeJoinReal, isSensitivePath };
