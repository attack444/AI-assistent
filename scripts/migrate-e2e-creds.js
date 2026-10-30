#!/usr/bin/env node
/**
 * Разовая миграция e2e-тестов с захардкоженных кредов на переменные окружения.
 *
 * Зачем: пароль прод-админа лежал открытым текстом в 7 spec-файлах, а тесты
 * ходят на живой прод. Пароль уже ротирован (старый не работает), но держать
 * его в репозитории всё равно нельзя.
 *
 * Скрипт идемпотентен: повторный запуск ничего не меняет.
 * Запуск: node scripts/migrate-e2e-creds.js
 */
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(process.cwd(), 'e2e', 'tests');
const ADMIN_EMAIL_LITERAL = '"slavasundukov887@yandex.ru"';
const ADMIN_PASS_LITERAL = '"password123"';

// Только файлы, где эти значения относятся к АДМИНУ. В demo-тестах
// ("demo@neobrain.site") пароль тоже "password123", но это ДРУГОЙ аккаунт —
// их не трогаем, иначе админский пароль уедет в демо-тесты.
const ADMIN_FILES = [
  'admin-forms.spec.ts',
  'admin-news.spec.ts',
  'chat-buttons.spec.ts',
  'mobile-smoke.spec.ts',
  'pages-audit.spec.ts',
  'payment-check.spec.ts',
  'projects-actions.spec.ts',
];

const IMPORT_LINE = 'import { ADMIN_EMAIL, ADMIN_PASSWORD } from "./_creds";';

let changed = 0;
for (const file of ADMIN_FILES) {
  const p = path.join(DIR, file);
  if (!fs.existsSync(p)) {
    console.log(`  SKIP (нет файла): ${file}`);
    continue;
  }
  const before = fs.readFileSync(p, 'utf8');
  let after = before;

  after = after.split(ADMIN_EMAIL_LITERAL).join('ADMIN_EMAIL');
  after = after.split(ADMIN_PASS_LITERAL).join('ADMIN_PASSWORD');

  // Комментарий-подсказка со старым паролем тоже не нужен.
  after = after.replace(/\/\/\s*Использует сидовый аккаунт[^\n]*\n/, '// Использует прод-админа (креды — из E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD).\n');

  if (after === before) {
    console.log(`  OK (уже без кредов): ${file}`);
    continue;
  }

  // Импорт ставим после первой строки импорта, если его ещё нет.
  if (!after.includes('from "./_creds"')) {
    const lines = after.split('\n');
    const idx = lines.findIndex((l) => l.startsWith('import '));
    if (idx === -1) lines.unshift(IMPORT_LINE);
    else lines.splice(idx + 1, 0, IMPORT_LINE);
    after = lines.join('\n');
  }

  fs.writeFileSync(p, after, 'utf8');
  changed++;
  console.log(`  PATCHED: ${file}`);
}

console.log(`\nГотово. Изменено файлов: ${changed}`);
