export type FileNode = {
  type: "file";
  name: string;
  path: string;
  language: "tsx" | "ts" | "css" | "json" | "md";
  content: string;
};

export type FolderNode = {
  type: "folder";
  name: string;
  path: string;
  children: TreeNode[];
};

export type TreeNode = FileNode | FolderNode;

const agentControllerSource = `import { z } from "zod";
import { runAgent } from "../llm.js";

const requestSchema = z.object({
  projectId: z.string(),
  prompt: z.string().min(1),
});

export async function createAgentTask(req, res) {
  const { projectId, prompt } = requestSchema.parse(req.body);

  const diff = await runAgent({ projectId, prompt });

  res.json({ ok: true, diff });
}
`;

const heroSource = `import { Button } from "@/components/ui/button";

export function Hero() {
  return (
    <section className="flex flex-col items-center gap-4 py-24 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">
        AI-агент, который правит код за вас
      </h1>
      <Button size="lg">Начать бесплатно</Button>
    </section>
  );
}
`;

const stylesSource = `:root {
  --radius: 0.5rem;
  --background: #09090b;
  --foreground: #fafafa;
}

.card {
  border-radius: var(--radius);
  background: var(--background);
  color: var(--foreground);
}
`;

const packageSource = `{
  "name": "neobrain-web",
  "version": "1.0.0",
  "scripts": {
    "dev": "node --watch src/index.js"
  }
}
`;

const readmeSource = `# NeoBrain

AI-агент правит код через diff, считает токены и биллит в рублях.

- /admin — хостинг-админка
- /ide — среда разработки с ИИ-агентом
`;

export const fileTree: TreeNode[] = [
  {
    type: "folder",
    name: "src",
    path: "src",
    children: [
      {
        type: "folder",
        name: "components",
        path: "src/components",
        children: [
          {
            type: "file",
            name: "Hero.tsx",
            path: "src/components/Hero.tsx",
            language: "tsx",
            content: heroSource,
          },
        ],
      },
      {
        type: "folder",
        name: "controllers",
        path: "src/controllers",
        children: [
          {
            type: "file",
            name: "agentController.js",
            path: "src/controllers/agentController.js",
            language: "ts",
            content: agentControllerSource,
          },
        ],
      },
      {
        type: "file",
        name: "styles.css",
        path: "src/styles.css",
        language: "css",
        content: stylesSource,
      },
    ],
  },
  {
    type: "file",
    name: "package.json",
    path: "package.json",
    language: "json",
    content: packageSource,
  },
  {
    type: "file",
    name: "README.md",
    path: "README.md",
    language: "md",
    content: readmeSource,
  },
];

export function flattenFiles(nodes: TreeNode[]): FileNode[] {
  return nodes.flatMap((node) =>
    node.type === "file" ? [node] : flattenFiles(node.children),
  );
}

export type ChatRole = "user" | "assistant";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: string;
};

export const initialChatMessages: ChatMessage[] = [
  {
    id: "msg_1",
    role: "user",
    content: "Добавь кнопку логина в Hero-секцию и подключи её к /auth/login.",
    createdAt: "2026-08-12T08:10:00Z",
  },
  {
    id: "msg_2",
    role: "assistant",
    content:
      "Готово! Добавил <Button> с обработчиком, который отправляет POST на /auth/login и показывает тост при ошибке. Diff применён к src/components/Hero.tsx.",
    createdAt: "2026-08-12T08:10:20Z",
  },
  {
    id: "msg_3",
    role: "user",
    content: "Проверь, чтобы форма не отправлялась повторно при быстром клике.",
    createdAt: "2026-08-12T08:11:05Z",
  },
  {
    id: "msg_4",
    role: "assistant",
    content:
      "Добавил disabled и спиннер на время запроса — повторные клики теперь игнорируются до ответа сервера.",
    createdAt: "2026-08-12T08:11:26Z",
  },
];
