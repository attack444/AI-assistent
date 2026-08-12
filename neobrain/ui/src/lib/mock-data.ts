export type SubscriptionStatus = "active" | "trial" | "expired" | "none";

export type UserRow = {
  id: string;
  name: string;
  email: string;
  registeredAt: string;
  plan: string;
  status: SubscriptionStatus;
  source: "neobrain" | "5mb2";
};

export type HealthMetrics = {
  cpuPercent: number;
  ramFreeGb: number;
  ramTotalGb: number;
  diskPercent: number;
};

export type FileNode = {
  id: string;
  name: string;
  type: "file" | "folder";
  language?: string;
  children?: FileNode[];
  content?: string;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

export const MOCK_HEALTH: HealthMetrics = {
  cpuPercent: 42,
  ramFreeGb: 6.4,
  ramTotalGb: 16,
  diskPercent: 68,
};

export const MOCK_USERS: UserRow[] = [
  {
    id: "u1",
    name: "Анна Ковалёва",
    email: "anna@studio.dev",
    registeredAt: "2026-08-12 09:14",
    plan: "Pro",
    status: "active",
    source: "neobrain",
  },
  {
    id: "u2",
    name: "Игорь Смирнов",
    email: "igor@games.io",
    registeredAt: "2026-08-12 08:51",
    plan: "Starter",
    status: "trial",
    source: "5mb2",
  },
  {
    id: "u3",
    name: "Мария Ли",
    email: "maria@neobrain.site",
    registeredAt: "2026-08-11 21:03",
    plan: "Business",
    status: "active",
    source: "neobrain",
  },
  {
    id: "u4",
    name: "Павел Орлов",
    email: "pavel@5mb2.ru",
    registeredAt: "2026-08-11 18:22",
    plan: "Free",
    status: "expired",
    source: "5mb2",
  },
  {
    id: "u5",
    name: "Елена Ветрова",
    email: "elena@agency.ru",
    registeredAt: "2026-08-11 14:40",
    plan: "Pro",
    status: "active",
    source: "neobrain",
  },
  {
    id: "u6",
    name: "Дмитрий Ким",
    email: "dmitry@mail.ru",
    registeredAt: "2026-08-10 11:05",
    plan: "—",
    status: "none",
    source: "neobrain",
  },
];

export const MOCK_FILE_TREE: FileNode[] = [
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
      <h1>NeoBrain</h1>
      <p>AI-среда разработки готова.</p>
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
  if (!res.ok) throw new Error("health failed");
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
  "name": "neobrain-preview",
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
    content: `# NeoBrain Preview

Проект для проверки в Docker-контейнере.
`,
  },
];

export function flattenFiles(nodes: FileNode[]): FileNode[] {
  const out: FileNode[] = [];
  const walk = (list: FileNode[]) => {
    for (const n of list) {
      if (n.type === "file") out.push(n);
      if (n.children) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

/** Имитация загрузки из БД */
export function delay(ms = 900) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
