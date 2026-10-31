const { cleanPreviewHtml } = require("../src/previewHtml");

describe("previewHtml", () => {
  const page = `<!doctype html><html><head><title>T</title><style>body{background:#fff}</style></head>
<body><h1>ZIP OK</h1>
<a href="https://neobrain.site/neobrain/uslugi?utm_source=watermark&utm_medium=deployed_site" style="position:fixed">Этот сайт создан ИИ на Neobrain.site. Попробовать бесплатно →</a>
<script src="https://neobrain.site/static/neobrain/js/site-widget.js?v=1" data-project="x" defer></script>
<script src="https://neobrain.site/static/neobrain/js/track.js?v=2"></script>
</body></html>`;

  test("вырезает водяной знак и скрипты виджета/трекера", () => {
    const out = cleanPreviewHtml(page, "dark");
    expect(out).not.toContain("Попробовать бесплатно");
    expect(out).not.toContain("site-widget.js");
    expect(out).not.toContain("track.js");
    // Пользовательский контент и стили не тронуты.
    expect(out).toContain("ZIP OK");
    expect(out).toContain("body{background:#fff}");
  });

  test("внедряет тему в head и не ломает разметку", () => {
    const dark = cleanPreviewHtml(page, "dark");
    expect(dark).toContain('<style id="nb-preview-theme">');
    expect(dark).toContain("background:#09090b");
    expect(dark.indexOf("nb-preview-theme")).toBeLessThan(dark.indexOf("</head>"));

    const light = cleanPreviewHtml(page, "light");
    expect(light).toContain("background:#f8fafc");
  });

  test("страница без head: тема всё равно применяется", () => {
    const out = cleanPreviewHtml("<html><body><h1>ZIP OK</h1></body></html>", "dark");
    expect(out).toContain('<style id="nb-preview-theme">');
    expect(out.indexOf("nb-preview-theme")).toBeGreaterThan(out.indexOf("<body"));
  });

  test("неизвестная тема → dark (безопасный дефолт)", () => {
    const out = cleanPreviewHtml("<html><body>x</body></html>", "hacker");
    expect(out).toContain("background:#09090b");
  });
});
