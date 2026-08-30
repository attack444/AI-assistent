import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";
import { ThemeSwitch } from "@/components/ThemeSwitch";

export const metadata: Metadata = {
  title: "NeoBrain Panel — панель сервера",
  description: "Чат, файлы и сайты на VPS",
};

// Тот же куки, что читает/пишет neobrain.site (см. neobrain-web common.js) —
// переключение темы на сайте отражается и в панели, и наоборот (общий домен).
const THEME_INIT_SCRIPT = `
(function () {
  var m = document.cookie.match(/(?:^|; )nb_theme_neobrain=([^;]*)/);
  var value = m ? decodeURIComponent(m[1]) : "default";
  if (value && value !== "default") document.documentElement.setAttribute("data-theme", value);
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <head>
        <Script id="theme-init" strategy="beforeInteractive">
          {THEME_INIT_SCRIPT}
        </Script>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        {children}
        <ThemeSwitch />
      </body>
    </html>
  );
}
