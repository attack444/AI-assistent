import { test } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";

const PAGES = [
  { path: "/neobrain", name: "01-neobrain-home" },
  { path: "/neobrain/about", name: "02-about" },
  { path: "/neobrain/agent", name: "03-agent" },
  { path: "/neobrain/blog", name: "04-blog" },
  { path: "/neobrain/chat", name: "05-chat" },
  { path: "/neobrain/deploy", name: "06-deploy" },
  { path: "/neobrain/examples", name: "07-examples" },
  { path: "/neobrain/faq", name: "08-faq" },
  { path: "/neobrain/forgot-password", name: "09-forgot-password" },
  { path: "/neobrain/guides/first-apk", name: "10-guide-apk" },
  { path: "/neobrain/learn", name: "11-learn" },
  { path: "/neobrain/login", name: "12-login" },
  { path: "/neobrain/plans", name: "13-plans" },
  { path: "/neobrain/reset-password", name: "14-reset-password" },
  { path: "/neobrain/seo-tools", name: "15-seo-tools" },
  { path: "/neobrain/uslugi", name: "16-uslugi" },
  { path: "/neobrain/privacy", name: "17-privacy" },
  { path: "/neobrain/oferta", name: "18-oferta" },
  { path: "/neobrain/refund", name: "19-refund" },
  { path: "/neobrain/requisites", name: "20-requisites" },
  { path: "/games", name: "21-5mb2-home" },
  { path: "/games/catalog", name: "22-5mb2-catalog" },
  { path: "/games/releases", name: "23-5mb2-releases" },
  { path: "/games/blog", name: "24-5mb2-blog" },
  { path: "/games/about", name: "25-5mb2-about" },
  { path: "/games/oferta", name: "26-5mb2-oferta" },
  { path: "/games/terms", name: "27-5mb2-terms" },
  { path: "/games/privacy", name: "28-5mb2-privacy" },
  { path: "/games/credits", name: "29-5mb2-credits" },
  { path: "/games/requisites", name: "30-5mb2-requisites" },
];

const OUT = "/tmp/content-dump";

test("dump all pages content", async ({ page }) => {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

  for (const p of PAGES) {
    try {
      const resp = await page.goto(p.path, { waitUntil: "domcontentloaded", timeout: 15000 });
      await page.waitForTimeout(500);

      const title = (await page.title().catch(() => "")) || "";
      const text = (await page.locator("body").innerText().catch(() => "")) || "";
      const h1s = await page.locator("h1").allTextContents();
      const h2s = await page.locator("h2").allTextContents();
      const h3s = await page.locator("h3").allTextContents();
      const links = await page.locator("a[href]").evaluateAll((els: Element[]) =>
        els.map((el) => ({ text: (el as HTMLElement).innerText.trim().slice(0, 80), href: (el as HTMLAnchorElement).href }))
      );
      const buttons = await page.locator("button, input[type=submit]").evaluateAll((els: Element[]) =>
        els.map((el) => ({ text: (el as HTMLElement).innerText.trim().slice(0, 80), id: (el as HTMLElement).id }))
      );

      const dump = {
        path: p.path,
        status: resp?.status() || 0,
        title,
        text,
        structure: { h1s, h2s, h3s },
        links,
        buttons,
      };
      fs.writeFileSync(path.join(OUT, p.name + ".json"), JSON.stringify(dump, null, 2), "utf-8");

      // Превью
      const preview = text.replace(/\s+/g, " ").trim().slice(0, 200);
      console.log(`\n=== ${p.name} (${p.path}) ===`);
      console.log(`  title: ${title}`);
      console.log(`  h1: ${h1s[0] || "—"}`);
      console.log(`  слов: ${text.trim().split(/\s+/).filter((w: string) => w.length > 1).length}`);
      console.log(`  превью: ${preview}...`);
    } catch (e: any) {
      console.log(`\n=== ${p.name} (${p.path}) === ERROR: ${(e.message || "").slice(0, 100)}`);
    }
  }
});
