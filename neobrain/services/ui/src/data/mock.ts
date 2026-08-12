export type SubscriptionStatus = "active" | "trial" | "expired" | "none";

export interface ServerHealth {
  cpuPercent: number;
  ramFreeGb: number;
  ramTotalGb: number;
  diskPercent: number;
  uptimeHours: number;
}

export interface RegisteredUser {
  id: string;
  name: string;
  email: string;
  registeredAt: string;
  plan: string;
  status: SubscriptionStatus;
}

export interface FileNode {
  id: string;
  name: string;
  type: "file" | "folder";
  language?: string;
  content?: string;
  children?: FileNode[];
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export const MOCK_HEALTH: ServerHealth = {
  cpuPercent: 42,
  ramFreeGb: 5.6,
  ramTotalGb: 16,
  diskPercent: 68,
  uptimeHours: 312,
};

export const MOCK_USERS: RegisteredUser[] = [
  {
    id: "u1",
    name: "Анна Ковалёва",
    email: "anna@studio.dev",
    registeredAt: "2026-08-11T14:22:00Z",
    plan: "Pro",
    status: "active",
  },
  {
    id: "u2",
    name: "Игорь Смирнов",
    email: "igor@neobrain.site",
    registeredAt: "2026-08-11T09:05:00Z",
    plan: "Starter",
    status: "trial",
  },
  {
    id: "u3",
    name: "Мария Лебедева",
    email: "m.lebedeva@games.ru",
    registeredAt: "2026-08-10T18:41:00Z",
    plan: "Business",
    status: "active",
  },
  {
    id: "u4",
    name: "Павел Орлов",
    email: "pavel@5mb2.ru",
    registeredAt: "2026-08-09T11:12:00Z",
    plan: "Starter",
    status: "expired",
  },
  {
    id: "u5",
    name: "Елена Волкова",
    email: "elena@agency.io",
    registeredAt: "2026-08-08T16:30:00Z",
    plan: "—",
    status: "none",
  },
];

export const MOCK_FILE_TREE: FileNode[] = [
  {
    id: "src",
    name: "src",
    type: "folder",
    children: [
      {
        id: "src/app.tsx",
        name: "App.tsx",
        type: "file",
        language: "typescript",
        content: `import { Routes, Route } from "react-router-dom";
import { AdminPage } from "@/pages/AdminPage";
import { IdePage } from "@/pages/IdePage";

export default function App() {
  return (
    <Routes>
      <Route path="/admin" element={<AdminPage />} />
      <Route path="/ide" element={<IdePage />} />
    </Routes>
  );
}
`,
      },
      {
        id: "src/main.tsx",
        name: "main.tsx",
        type: "file",
        language: "typescript",
        content: `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
`,
      },
      {
        id: "src/components",
        name: "components",
        type: "folder",
        children: [
          {
            id: "src/components/button.tsx",
            name: "button.tsx",
            type: "file",
            language: "typescript",
            content: `export function Button({ children }: { children: React.ReactNode }) {
  return <button className="rounded-lg bg-primary px-4 py-2">{children}</button>;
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
  "name": "neobrain-demo",
  "private": true,
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  }
}
`,
  },
  {
    id: "readme.md",
    name: "README.md",
    type: "file",
    language: "markdown",
    content: `# NeoBrain Demo Project

AI-среда разработки для neobrain.site.
`,
  },
];

export const MOCK_CHAT: ChatMessage[] = [
  {
    id: "m1",
    role: "assistant",
    content: "Привет! Я AI-агент NeoBrain. Открой файл или опиши задачу — внесу правки через diff.",
    createdAt: new Date(Date.now() - 60_000).toISOString(),
  },
];
