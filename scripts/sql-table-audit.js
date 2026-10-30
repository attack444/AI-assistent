#!/usr/bin/env node
/**
 * Проверка: таблицы, к которым код обращается сырым SQL, реально существуют
 * в схеме Prisma / миграциях.
 *
 * Prisma-модели не проверяем — их валидирует сам клиент. Интересны именно
 * $queryRaw / $executeRaw, потому что опечатка в имени таблицы там ловится
 * только в рантайме (500 вместо понятной ошибки на старте).
 *
 * Запуск: node scripts/sql-table-audit.js
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = process.cwd();
const SKIP_DIRS = new Set(['node_modules', '.git', 'data', '.next', '__pycache__']);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = walk(ROOT).filter((f) => f.endsWith('.js'));
const schema = fs.readFileSync(path.join(ROOT, 'neobrain', 'prisma', 'schema.prisma'), 'utf8');

const known = new Set();
for (const m of schema.matchAll(/^model\s+(\w+)/gm)) known.add(m[1].toLowerCase());
for (const m of schema.matchAll(/@@map\("([a-z_]+)"\)/g)) known.add(m[1]);

// Таблицы, которые точно создаются миграциями (перепроверка)
const migDir = path.join(ROOT, 'neobrain', 'prisma', 'migrations');
for (const d of fs.readdirSync(migDir, { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  const sqlPath = path.join(migDir, d.name, 'migration.sql');
  if (!fs.existsSync(sqlPath)) continue;
  const sql = fs.readFileSync(sqlPath, 'utf8');
  for (const m of sql.matchAll(/CREATE TABLE(?:\s+IF NOT EXISTS)?\s+"?([a-z_][a-z0-9_]*)"?/gi)) {
    known.add(m[1].toLowerCase());
  }
}

// Извлекаем имена таблиц из INSERT INTO / UPDATE / DELETE FROM / FROM / JOIN
const SQL_RE = /\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM|FROM|JOIN)\s+"?([a-z_][a-z0-9_]*)"?/gi;
const RAW_CALL = /\$(?:query|execute)Raw(?:Unsafe)?\s*`([^`]*)`/g;
const RAW_CALL_STR = /\$(?:query|execute)Raw(?:Unsafe)?\s*\(\s*['"`]([\s\S]*?)['"`]/g;

const findings = [];
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  if (!src.includes('Raw')) continue;
  const rel = path.relative(ROOT, f).replace(/\\/g, '/');
  const chunks = [];
  let m;
  RAW_CALL.lastIndex = 0;
  while ((m = RAW_CALL.exec(src))) chunks.push(m[1]);
  RAW_CALL_STR.lastIndex = 0;
  while ((m = RAW_CALL_STR.exec(src))) chunks.push(m[1]);

  for (const chunk of chunks) {
    let mm;
    SQL_RE.lastIndex = 0;
    while ((mm = SQL_RE.exec(chunk))) {
      const tbl = mm[1].toLowerCase();
      // пропускаем плейсхолдеры и generic-слова
      if (['select', 'set', 'where', 'values', 'on', 'as'].includes(tbl)) continue;
      // $executeRaw`SELECT 1` и конструкции вроде FROM (SELECT ... пропускаем
      if (!known.has(tbl)) {
        findings.push({ file: rel, table: tbl, snippet: chunk.replace(/\s+/g, ' ').slice(0, 110) });
      }
    }
  }
}

if (!findings.length) {
  console.log('OK: все таблицы из сырого SQL есть в схеме/миграциях.');
} else {
  console.log(`НАЙДЕНО ${findings.length} обращений к неизвестным таблицам:\n`);
  for (const f of findings) {
    console.log(`  ${f.file}`);
    console.log(`    таблица: ${f.table}`);
    console.log(`    SQL:     ${f.snippet}\n`);
  }
}
console.log(`\nТаблиц известно (schema + migrations): ${known.size}`);
