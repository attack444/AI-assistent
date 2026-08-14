// =============================================================================
//  Personalized PageRank (паттерн Aider, шаг 2) — power iteration.
//  Граф: рёбра u→v означают «файл u ссылается на символ, определённый в v».
//  Поэтому «часто используемые» файлы (v) набирают высокий ранг.
//
//  nodes: string[]                     — id узлов (файлов)
//  edges: {from, to, weight}[]         — взвешенные направленные рёбра
//  personalization: {node: weight}     — смещение (файлы, упомянутые в задаче)
// =============================================================================
function pagerank(nodes, edges, personalization = {}, { d = 0.85, iters = 50, tol = 1e-6 } = {}) {
  const N = nodes.length;
  if (N === 0) return {};
  const idx = new Map(nodes.map((n, i) => [n, i]));

  // Исходящие рёбра и суммарный вес по узлу.
  const out = nodes.map(() => []);
  const outW = new Array(N).fill(0);
  for (const e of edges) {
    const a = idx.get(e.from), b = idx.get(e.to);
    if (a == null || b == null) continue;
    const w = e.weight || 1;
    out[a].push([b, w]);
    outW[a] += w;
  }

  // Вектор персонализации (нормализованный). По умолчанию равномерный.
  let pers = new Array(N).fill(0);
  let psum = 0;
  for (const [node, w] of Object.entries(personalization)) {
    const i = idx.get(node);
    if (i != null) { pers[i] += w; psum += w; }
  }
  if (psum === 0) pers = new Array(N).fill(1 / N);
  else pers = pers.map((x) => x / psum);

  let rank = new Array(N).fill(1 / N);
  for (let it = 0; it < iters; it++) {
    const next = new Array(N).fill(0);
    let dangling = 0;
    for (let i = 0; i < N; i++) {
      if (outW[i] === 0) { dangling += rank[i]; continue; } // висячие узлы → в персонализацию
      for (const [j, w] of out[i]) next[j] += (rank[i] * w) / outW[i];
    }
    let diff = 0;
    for (let i = 0; i < N; i++) {
      const v = (1 - d) * pers[i] + d * (next[i] + dangling * pers[i]);
      diff += Math.abs(v - rank[i]);
      next[i] = v;
    }
    rank = next;
    if (diff < tol) break;
  }
  const result = {};
  nodes.forEach((n, i) => (result[n] = rank[i]));
  return result;
}

module.exports = { pagerank };
