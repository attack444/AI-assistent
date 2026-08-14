// =============================================================================
//  RepoMap (паттерн Aider): компактная карта проекта под токен-бюджет.
//  Пайплайн: извлечь символы → построить граф ссылок → PageRank →
//  распределить ранг на символы → упаковать топ под бюджет.
//
//  Зачем: не гонять в LLM весь код на каждой итерации, а давать компактную
//  «карту» (файлы + ключевые символы). Прямая экономия токенов DeepSeek.
// =============================================================================
const path = require("path");
const { extract } = require("./extract");
const { pagerank } = require("./pagerank");
const { fitToBudget } = require("./budget");

const longName = (n) => (n && n.length >= 8 ? 2 : 1);

// files: [{path, content}], opts: {budgetTokens, mentioned:[]}
function buildRepoMap(files, opts = {}) {
  const budgetTokens = opts.budgetTokens || 1024;
  const mentioned = new Set((opts.mentioned || []).map(String));

  // 1) Символы (теги) по всем файлам.
  const tags = [];
  for (const f of files) for (const t of extract(f.path, f.content || "")) tags.push(t);

  // Индексы: где определён символ, сколько раз на него ссылаются.
  const defsByName = new Map(); // name -> [files]
  const defTags = [];           // все определения
  const refCount = new Map();   // name -> число ссылок
  const byBasename = new Map(); // basename -> file (для script src)
  for (const f of files) byBasename.set(path.basename(f.path), f.path);

  for (const t of tags) {
    if (t.kind === "def") {
      defTags.push(t);
      if (!defsByName.has(t.name)) defsByName.set(t.name, []);
      defsByName.get(t.name).push(t.file);
    } else if (t.kind === "ref" && !t.local) {
      refCount.set(t.name, (refCount.get(t.name) || 0) + 1);
    }
  }

  // 2) Рёбра графа: referencer → definer.
  const nodes = files.map((f) => f.path);
  const edges = [];
  for (const t of tags) {
    if (t.kind === "ref" && !t.local) {
      for (const def of defsByName.get(t.name) || []) {
        if (def !== t.file) edges.push({ from: t.file, to: def, weight: longName(t.name) * (mentioned.has(t.name) ? 10 : 1) });
      }
    } else if (t.kind === "fileref") {
      const target = byBasename.get(path.basename(t.name));
      if (target && target !== t.file) edges.push({ from: t.file, to: target, weight: 3 });
    }
  }

  // 3) Персонализация: файлы, упомянутые в задаче (по имени/символу), важнее.
  const personalization = {};
  for (const f of files) {
    const base = path.basename(f.path).toLowerCase();
    if ([...mentioned].some((m) => base.includes(String(m).toLowerCase()))) personalization[f.path] = 3;
  }

  // 4) PageRank по файлам.
  const fileRank = pagerank(nodes, edges, personalization);

  // 5) Ранг файла → на его символы (важнее часто используемые и длинные имена).
  const ranked = defTags
    .map((d) => ({
      ...d,
      score: (fileRank[d.file] || 0) * (1 + (refCount.get(d.name) || 0)) * longName(d.name),
    }))
    .sort((a, b) => b.score - a.score);

  // 6) Упаковка под бюджет: рендер группами по файлам.
  const render = (subset) => {
    const byFile = new Map();
    for (const r of subset) {
      if (!byFile.has(r.file)) byFile.set(r.file, []);
      byFile.get(r.file).push(r);
    }
    // Порядок файлов — по максимальному рангу символа в файле.
    const order = [...byFile.keys()].sort((a, b) => (fileRank[b] || 0) - (fileRank[a] || 0));
    return order
      .map((file) => {
        const syms = byFile.get(file).sort((a, b) => a.line - b.line).map((s) => `  ${s.line}: ${s.name}`);
        return `${file}:\n${syms.join("\n")}`;
      })
      .join("\n\n");
  };

  const fit = fitToBudget(ranked, budgetTokens, render);
  return { map: fit.text, ranked, fileRank, symbolsUsed: fit.used, totalSymbols: ranked.length };
}

module.exports = { buildRepoMap };
