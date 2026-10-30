#!/usr/bin/env node
/**
 * Аудит переменных окружения: что используется в коде vs что описано в
 * примерах .env и что передаётся в docker-stack.yml.
 *
 * Запуск: node scripts/env-audit.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.cwd();
const SKIP_DIRS = new Set(['node_modules', '.git', 'data', '.next', '__pycache__']);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = walk(ROOT);
// Себя не сканируем: в комментариях этого файла есть примеры вида
// `const { FOO, BAR } = process.env`, которые иначе попадут в отчёт.
// Файл — ES-модуль, поэтому __filename недоступен, берём import.meta.url.
const SELF = path.resolve(fileURLToPath(import.meta.url));
const jsFiles = files.filter(
  (f) => (f.endsWith('.js') || f.endsWith('.mjs') || f.endsWith('.cjs')) && path.resolve(f) !== SELF
);

const used = new Map(); // var -> Set(files)
// Три способа чтения, которые реально встречаются в коде:
//   process.env.FOO
//   process.env["FOO"]
//   const { FOO, BAR } = process.env      // ← mailer.js и др., без этого ложно
//                                            «не используется»
const RE_DOT = /process\.env\.([A-Z][A-Z0-9_]+)/g;
const RE_BRACKET = /process\.env\[\s*['"`]([A-Z][A-Z0-9_]+)['"`]\s*\]/g;
const RE_DESTRUCTURE = /(?:const|let|var)\s*\{([^}]*)\}\s*=\s*process\.env\b/g;

for (const f of jsFiles) {
  const src = fs.readFileSync(f, 'utf8');
  const rel = path.relative(ROOT, f).replace(/\\/g, '/');
  for (const re of [RE_DOT, RE_BRACKET]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src))) {
      if (!used.has(m[1])) used.set(m[1], new Set());
      used.get(m[1]).add(rel);
    }
  }
  RE_DESTRUCTURE.lastIndex = 0;
  let d;
  while ((d = RE_DESTRUCTURE.exec(src))) {
    for (const part of d[1].split(',')) {
      // "FOO: alias" и "FOO = default" → берём исходное имя
      const name = part.split(/[:=]/)[0].trim();
      if (!/^[A-Z][A-Z0-9_]+$/.test(name)) continue;
      if (!used.has(name)) used.set(name, new Set());
      used.get(name).add(rel);
    }
  }
}

function parseEnvFile(p) {
  const out = new Set();
  if (!fs.existsSync(p)) return out;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z][A-Z0-9_]+)\s*=/);
    if (m) out.add(m[1]);
  }
  return out;
}

const exampleNeobrain = parseEnvFile(path.join(ROOT, 'neobrain', '.env.example'));
const exampleDeploy = parseEnvFile(path.join(ROOT, 'project', 'deploy', '.env.example'));

const stackVars = new Set();
const stackPath = path.join(ROOT, 'project', 'deploy', 'docker-stack.yml');
if (fs.existsSync(stackPath)) {
  const src = fs.readFileSync(stackPath, 'utf8');
  for (const m of src.matchAll(/\$\{([A-Z][A-Z0-9_]+)/g)) stackVars.add(m[1]);
  for (const m of src.matchAll(/^\s{6}([A-Z][A-Z0-9_]+):/gm)) stackVars.add(m[1]);
}

const all = [...used.keys()].sort();
const undocumented = all.filter((v) => !exampleNeobrain.has(v) && !exampleDeploy.has(v));
const unusedInExample = [...exampleNeobrain].sort().filter((v) => !used.has(v));

console.log(`JS-файлов просканировано: ${jsFiles.length}`);
console.log(`Переменных окружения в коде: ${all.length}`);
console.log(`neobrain/.env.example: ${exampleNeobrain.size}`);
console.log(`project/deploy/.env.example: ${exampleDeploy.size}`);
console.log(`docker-stack.yml (упоминаний): ${stackVars.size}`);

console.log(`\n=== ${undocumented.length} переменных используются в коде, но НЕ описаны ни в одном .env.example ===`);
for (const v of undocumented) {
  const where = [...used.get(v)].slice(0, 3).join(', ');
  console.log(`  ${v.padEnd(34)} ${where}`);
}

console.log(`\n=== ${unusedInExample.length} переменных описаны в neobrain/.env.example, но не используются в коде ===`);
for (const v of unusedInExample) console.log(`  ${v}`);

const inCodeNotInStack = all.filter((v) => !stackVars.has(v));
console.log(`\n=== ${inCodeNotInStack.length} переменных в коде отсутствуют в docker-stack.yml ===`);
console.log('  ' + inCodeNotInStack.join(' '));
