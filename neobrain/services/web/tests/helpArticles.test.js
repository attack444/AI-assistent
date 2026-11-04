// Справка должна соответствовать канону: без хостинга/деплоя/доменов/SSL
// и с рабочими ссылками на существующие статьи.
const help = require("../src/helpArticles");

describe("helpArticles", () => {
  test("статьи уникальны и у каждой есть категория/текст", () => {
    const all = help.all();
    expect(all.length).toBeGreaterThanOrEqual(12);
    const slugs = new Set();
    const cats = new Set(help.categories().map((c) => c.id));
    for (const a of all) {
      expect(a.slug).toBeTruthy();
      expect(slugs.has(a.slug)).toBe(false);
      slugs.add(a.slug);
      expect(cats.has(a.category)).toBe(true);
      expect(a.title.length).toBeGreaterThan(3);
      expect(a.summary.length).toBeGreaterThan(10);
      expect(a.body.length).toBeGreaterThan(50);
    }
  });

  test("старые статьи про хостинг/деплой/домены удалены", () => {
    for (const slug of ["hosting-plans", "deploy", "domain-ssl", "backups", "staging", "refund"]) {
      expect(help.bySlug(slug)).toBeNull();
    }
  });

  test("все ссылки разделов ведут на существующие статьи", () => {
    const sections = help.sections();
    expect(sections.length).toBe(6);
    for (const s of sections) {
      expect(s.title).toBeTruthy();
      expect(s.links.length).toBeGreaterThan(0);
      for (const l of s.links) {
        if (!l.href.startsWith("/help/")) continue;
        const slug = l.href.slice("/help/".length);
        expect(help.bySlug(slug)).toBeTruthy();
      }
    }
  });

  test("категории и заголовок категории согласованы", () => {
    for (const c of help.categories()) {
      expect(help.categoryTitle(c.id)).toBe(c.title);
      expect(help.byCategory(c.id).length).toBeGreaterThan(0);
    }
  });
});
