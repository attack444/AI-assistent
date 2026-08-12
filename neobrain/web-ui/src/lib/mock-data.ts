export type ServerHealth = {
  cpuPercent: number;
  ramFreeGb: number;
  ramTotalGb: number;
  diskUsedPercent: number;
};

export type SubscriptionStatus = "active" | "trial" | "expired" | "none";

export type AdminUser = {
  id: string;
  name: string;
  email: string;
  registeredAt: string;
  subscription: SubscriptionStatus;
  product: "neobrain" | "5mb2";
};

export type IdeFileNode = {
  id: string;
  name: string;
  type: "file" | "folder";
  language?: string;
  content?: string;
  children?: IdeFileNode[];
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

export const MOCK_HEALTH: ServerHealth = {
  cpuPercent: 42,
  ramFreeGb: 3.6,
  ramTotalGb: 6,
  diskUsedPercent: 61,
};

export const MOCK_USERS: AdminUser[] = [
  {
    id: "u1",
    name: "Анна Ковалёва",
    email: "anna@studio.dev",
    registeredAt: "2026-08-12T07:14:00Z",
    subscription: "active",
    product: "neobrain",
  },
  {
    id: "u2",
    name: "Игорь Петров",
    email: "igor@games.local",
    registeredAt: "2026-08-11T18:02:00Z",
    subscription: "trial",
    product: "5mb2",
  },
  {
    id: "u3",
    name: "Мария Сундук",
    email: "maria@neobrain.site",
    registeredAt: "2026-08-11T12:40:00Z",
    subscription: "active",
    product: "neobrain",
  },
  {
    id: "u4",
    name: "Дмитрий Волков",
    email: "dmitry@5mb2.ru",
    registeredAt: "2026-08-10T21:15:00Z",
    subscription: "expired",
    product: "5mb2",
  },
  {
    id: "u5",
    name: "Елена Новикова",
    email: "elena@client.ru",
    registeredAt: "2026-08-10T09:33:00Z",
    subscription: "none",
    product: "neobrain",
  },
];

export const MOCK_FILE_TREE: IdeFileNode[] = [
  {
    id: "src",
    name: "src",
    type: "folder",
    children: [
      {
        id: "src/app",
        name: "app",
        type: "folder",
        children: [
          {
            id: "src/app/page.tsx",
            name: "page.tsx",
            type: "file",
            language: "typescript",
            content: `export default function Home() {
  return (
    <main className="p-8">
      <h1>NeoBrain Studio</h1>
      <p>AI-среда разработки</p>
    </main>
  );
}
`,
          },
          {
            id: "src/app/layout.tsx",
            name: "layout.tsx",
            type: "file",
            language: "typescript",
            content: `export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
`,
          },
        ],
      },
      {
        id: "src/lib",
        name: "lib",
        type: "folder",
        children: [
          {
            id: "src/lib/api.ts",
            name: "api.ts",
            type: "file",
            language: "typescript",
            content: `export async function fetchHealth() {
  const res = await fetch("/api/health");
  if (!res.ok) throw new Error("health check failed");
  return res.json();
}
`,
          },
        ],
      },
    ],
  },
  {
    id: "package.json",
    name: "package.json",
    type: "file",
    language: "json",
    content: `{
  "name": "neobrain-project",
  "version": "0.1.0",
  "private": true
}
`,
  },
  {
    id: "README.md",
    name: "README.md",
    type: "file",
    language: "markdown",
    content: `# NeoBrain Project

Редактируйте код вместе с ИИ-агентом.
`,
  },
];
