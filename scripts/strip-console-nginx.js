#!/usr/bin/env node
/**
 * Вырезает из nginx-конфигов репозитория location-блоки панели /console,
 * заменяя их на `return 410` (то же, что сделано на живом сервере 2026-10-30).
 *
 * Идемпотентно: блок, где уже есть `return 410`, не трогается.
 * Запуск: node scripts/strip-console-nginx.js
 */
const fs = require('node:fs');
const path = require('node:path');

const FILES = [
  'project/deploy/nginx.conf',
  'project/deploy/nginx-platform.conf.template',
  'project/deploy/nginx-live-snapshots/neobrain-site.conf',
];

const NOTE = '2026-10-30: панель /console выведена из эксплуатации.';

function patch(file) {
  const p = path.join(process.cwd(), file);
  if (!fs.existsSync(p)) {
    console.log(`  SKIP (нет файла): ${file}`);
    return 0;
  }
  const lines = fs.readFileSync(p, 'utf8').split('\n');
  const out = [];
  let i = 0;
  let changed = 0;
  let kept = 0;

  while (i < lines.length) {
    const line = lines[i];
    const s = line.trim();
    const isConsoleLocation = s.startsWith('location ') && s.includes('/console') && s.endsWith('{');

    if (!isConsoleLocation) {
      out.push(line);
      i += 1;
      continue;
    }

    // Находим конец блока по балансу скобок.
    let depth = 0;
    let seen = false;
    const body = [];
    let j = i;
    while (j < lines.length) {
      depth += (lines[j].match(/\{/g) || []).length;
      depth -= (lines[j].match(/\}/g) || []).length;
      if (lines[j].includes('{')) seen = true;
      body.push(lines[j]);
      j += 1;
      if (seen && depth === 0) break;
    }

    if (body.some((b) => b.includes('return 410'))) {
      out.push(...body);
      kept += 1;
      i = j;
      continue;
    }

    const indent = line.slice(0, line.length - line.trimStart().length);
    out.push(`${indent}# ${NOTE}`);
    out.push(`${indent}${s}`);
    out.push(`${indent}    return 410;`);
    out.push(`${indent}}}`);
    changed += 1;
    i = j;
  }

  fs.writeFileSync(p, out.join('\n'), 'utf8');
  console.log(`  ${changed ? 'PATCHED' : 'OK     '} ${file} (заменено ${changed}, уже 410 ${kept})`);
  return changed;
}

let total = 0;
for (const f of FILES) total += patch(f);
console.log(`\nВсего заменено блоков: ${total}`);
