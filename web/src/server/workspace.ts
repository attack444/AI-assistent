import type { FileNode } from "@/lib/types";

/**
 * The demo project an IDE session is opened against. `tree` drives the file
 * explorer, `contents` is what the editor loads when a file is opened.
 */

export const tree: FileNode[] = [
  {
    name: "app",
    path: "app",
    type: "dir",
    children: [
      {
        name: "(marketing)",
        path: "app/(marketing)",
        type: "dir",
        children: [
          {
            name: "page.tsx",
            path: "app/(marketing)/page.tsx",
            type: "file",
            language: "tsx",
          },
          {
            name: "pricing.tsx",
            path: "app/(marketing)/pricing.tsx",
            type: "file",
            language: "tsx",
          },
        ],
      },
      { name: "layout.tsx", path: "app/layout.tsx", type: "file", language: "tsx" },
      { name: "globals.css", path: "app/globals.css", type: "file", language: "css" },
    ],
  },
  {
    name: "components",
    path: "components",
    type: "dir",
    children: [
      {
        name: "hero.tsx",
        path: "components/hero.tsx",
        type: "file",
        language: "tsx",
      },
      {
        name: "lead-form.tsx",
        path: "components/lead-form.tsx",
        type: "file",
        language: "tsx",
      },
    ],
  },
  {
    name: "lib",
    path: "lib",
    type: "dir",
    children: [
      { name: "api.ts", path: "lib/api.ts", type: "file", language: "ts" },
      { name: "seo.ts", path: "lib/seo.ts", type: "file", language: "ts" },
    ],
  },
  { name: "package.json", path: "package.json", type: "file", language: "json" },
  { name: "Dockerfile", path: "Dockerfile", type: "file", language: "docker" },
  { name: "README.md", path: "README.md", type: "file", language: "md" },
];

export const contents: Record<string, string> = {
  "app/(marketing)/page.tsx": `import { Hero } from "@/components/hero";
import { LeadForm } from "@/components/lead-form";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Сундук Студия — сайты под ключ",
  description: "Лендинги и интернет-магазины за 7 дней.",
});

export default function MarketingPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-16">
      <Hero
        title="Сайт, который продаёт"
        subtitle="Запускаем за неделю. Без конструкторов."
      />
      <LeadForm source="landing-hero" />
    </main>
  );
}
`,
  "app/(marketing)/pricing.tsx": `const PLANS = [
  { id: "start", title: "Старт", price: 29000, features: ["Лендинг", "Адаптив", "SEO-база"] },
  { id: "pro", title: "Про", price: 74000, features: ["До 10 страниц", "Блог", "Интеграции"] },
  { id: "max", title: "Максимум", price: 149000, features: ["Магазин", "CRM", "Поддержка 24/7"] },
];

export function Pricing() {
  return (
    <section className="grid gap-4 md:grid-cols-3">
      {PLANS.map((plan) => (
        <article key={plan.id} className="rounded-lg border p-5">
          <h3 className="font-medium">{plan.title}</h3>
          <p className="mt-2 text-2xl font-semibold">
            {plan.price.toLocaleString("ru-RU")} ₽
          </p>
          <ul className="mt-4 space-y-1 text-sm text-zinc-400">
            {plan.features.map((feature) => (
              <li key={feature}>· {feature}</li>
            ))}
          </ul>
        </article>
      ))}
    </section>
  );
}
`,
  "app/layout.tsx": `import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://sunduk.studio"),
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ru" className="dark">
      <body className="bg-zinc-950 text-zinc-50 antialiased">{children}</body>
    </html>
  );
}
`,
  "app/globals.css": `@import "tailwindcss";

:root {
  --brand: #8b5cf6;
  --radius: 8px;
}

.button-primary {
  background: var(--brand);
  border-radius: var(--radius);
  padding: 10px 18px;
  font-weight: 600;
  transition: filter 0.15s ease;
}

.button-primary:hover {
  filter: brightness(1.1);
}

.button-primary:disabled {
  opacity: 0.5;
  pointer-events: none;
}
`,
  "components/hero.tsx": `interface HeroProps {
  title: string;
  subtitle: string;
}

export function Hero({ title, subtitle }: HeroProps) {
  return (
    <header className="py-20 text-center">
      <h1 className="text-balance text-5xl font-semibold tracking-tight">
        {title}
      </h1>
      <p className="mt-4 text-lg text-zinc-400">{subtitle}</p>
    </header>
  );
}
`,
  "components/lead-form.tsx": `"use client";

import { useState } from "react";
import { sendLead } from "@/lib/api";

export function LeadForm({ source }: { source: string }) {
  const [phone, setPhone] = useState("");
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (isPending) return;

    setIsPending(true);
    try {
      await sendLead({ phone, source });
    } finally {
      setIsPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex gap-2">
      <input
        value={phone}
        onChange={(event) => setPhone(event.target.value)}
        placeholder="+7 900 000-00-00"
        className="flex-1 rounded-lg border px-3 py-2"
      />
      <button className="button-primary" disabled={isPending}>
        {isPending ? "Отправляем…" : "Оставить заявку"}
      </button>
    </form>
  );
}
`,
  "lib/api.ts": `const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "/api";

export interface Lead {
  phone: string;
  source: string;
}

export async function sendLead(lead: Lead): Promise<{ id: string }> {
  const response = await fetch(BASE_URL + "/leads", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(lead),
  });

  if (!response.ok) {
    throw new Error("Не удалось отправить заявку");
  }

  return response.json();
}
`,
  "lib/seo.ts": `import type { Metadata } from "next";

interface SeoInput {
  title: string;
  description: string;
  image?: string;
}

export function buildMetadata({ title, description, image }: SeoInput): Metadata {
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: image ? [{ url: image }] : undefined,
      locale: "ru_RU",
      type: "website",
    },
    twitter: { card: "summary_large_image", title, description },
  };
}
`,
  "package.json": `{
  "name": "sunduk-studio",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start"
  },
  "dependencies": {
    "next": "16.3.0",
    "react": "19.2.8",
    "react-dom": "19.2.8"
  }
}
`,
  Dockerfile: `FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

EXPOSE 3000
CMD ["npm", "start"]
`,
  "README.md": `# Сундук Студия

Лендинг клиента, собранный ИИ-агентом NeoBrain.

## Запуск

\`\`\`bash
npm install
npm run dev
\`\`\`

## Деплой

Контейнер собирается из \`Dockerfile\` и разворачивается на общий VPS
через кнопку «Развернуть сайт для проверки» в IDE.
`,
};

/** Canned agent answers — deterministic, so the demo chat always reads well. */
export function draftAgentReply(prompt: string): string {
  const normalized = prompt.toLowerCase();

  if (normalized.includes("тест") || normalized.includes("test")) {
    return `Добавлю тесты на \`LeadForm\`:

1. Отправка формы вызывает \`sendLead\` ровно один раз.
2. Повторный клик во время запроса игнорируется (кнопка \`disabled\`).
3. При ошибке сети показывается тост.

Создать файл \`components/lead-form.test.tsx\`?`;
  }

  if (normalized.includes("деплой") || normalized.includes("docker")) {
    return `Сборка идёт из \`Dockerfile\` (multi-stage, node:22-alpine).

Чтобы проверить сайт, нажмите «Развернуть сайт для проверки» — контейнер
поднимется на превью-домене, а индикатор Docker в шапке станет зелёным.`;
  }

  if (normalized.includes("seo") || normalized.includes("мета")) {
    return `В \`lib/seo.ts\` уже есть \`buildMetadata\`. Что стоит добавить:

- \`alternates.canonical\` — чтобы не плодить дубли страниц;
- \`robots\` для черновиков;
- JSON-LD \`Organization\` в \`app/layout.tsx\`.

Могу внести правки диффом — скажите слово.`;
  }

  return `Посмотрел \`${"components/lead-form.tsx"}\`. Форма уже защищена от двойной
отправки через флаг \`isPending\`, но состояние ошибки не показывается
пользователю.

Предлагаю: перехватывать исключение из \`sendLead\` и выводить тост.
Готовлю правку — подтвердите, и применю дифф.`;
}
