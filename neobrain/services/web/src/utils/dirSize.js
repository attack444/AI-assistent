// Рекурсивный размер папки (без symlink'ов). Для лимитов диска.
const fs = require("fs/promises");
const path = require("path");

async function dirSize(dir, seen) {
  let total = 0;
  let entries = [];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (e) {
    return 0;
  }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    try {
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) total += await dirSize(full, seen);
      else if (ent.isFile()) total += (await fs.stat(full)).size;
    } catch (e) { /* пропускаем нечитаемое */ }
  }
  return total;
}

module.exports = { dirSize };
