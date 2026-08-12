export type FileNode = {
  name: string;
  path: string;
  type: "file" | "folder";
  language?: "tsx" | "ts" | "css" | "json" | "md";
  children?: FileNode[];
};

export const fileTree: FileNode[] = [
  {
    name: "src",
    path: "src",
    type: "folder",
    children: [
      {
        name: "components",
        path: "src/components",
        type: "folder",
        children: [
          {
            name: "AgentChat.tsx",
            path: "src/components/AgentChat.tsx",
            type: "file",
            language: "tsx",
          },
          {
            name: "Sidebar.tsx",
            path: "src/components/Sidebar.tsx",
            type: "file",
            language: "tsx",
          },
        ],
      },
      {
        name: "app.tsx",
        path: "src/app.tsx",
        type: "file",
        language: "tsx",
      },
      {
        name: "styles.css",
        path: "src/styles.css",
        type: "file",
        language: "css",
      },
    ],
  },
  {
    name: "package.json",
    path: "package.json",
    type: "file",
    language: "json",
  },
  {
    name: "README.md",
    path: "README.md",
    type: "file",
    language: "md",
  },
];

export const fileContents: Record<string, string> = {
  "src/app.tsx": `import { AgentChat } from "./components/AgentChat";
import { Sidebar } from "./components/Sidebar";

export default function App() {
  const [project, setProject] = useState("neobrain-web");

  // ИИ-агент правит только диф, а не весь файл — это дешевле
  return (
    <div className="ide-shell">
      <Sidebar activeProject={project} onSelect={setProject} />
      <main className="ide-editor">
        <EditorTabs files={openFiles} />
        <CodeEditor value={code} onChange={setCode} />
      </main>
      <AgentChat projectId={project} />
    </div>
  );
}
`,
  "src/components/AgentChat.tsx": `import { useEffect, useRef, useState } from "react";

export function AgentChat({ projectId }: { projectId: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function send(text: string) {
    const quote = await fetch("/api/agent/quote", {
      method: "POST",
      body: JSON.stringify({ projectId, text }),
    });
    // показываем цену до запуска, прежде чем тратить токены
    console.log(await quote.json());
  }

  return null;
}
`,
  "src/components/Sidebar.tsx": `type SidebarProps = {
  activeProject: string;
  onSelect: (id: string) => void;
};

export function Sidebar({ activeProject, onSelect }: SidebarProps) {
  return (
    <aside className="w-60 border-r">
      {/* дерево файлов проекта */}
    </aside>
  );
}
`,
  "src/styles.css": `:root {
  --bg: #09090b;
  --fg: #fafafa;
  --primary: #a78bfa;
  --radius: 8px;
}

.ide-shell {
  display: flex;
  height: 100vh;
  background: var(--bg);
  color: var(--fg);
}
`,
  "package.json": `{
  "name": "neobrain-ide",
  "private": true,
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build"
  },
  "dependencies": {
    "react": "^19.0.0",
    "react-dom": "^19.0.0"
  }
}
`,
  "README.md": `# NeoBrain IDE

Встроенная AI-среда разработки для проектов neobrain.site.
Правки кода агент присылает в виде diff, а не всего файла.
`,
};

export type ChatRole = "user" | "assistant";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  text: string;
  time: string;
};

export const initialChatMessages: ChatMessage[] = [
  {
    id: "m1",
    role: "user",
    text: "Добавь обработку ошибки, если API /api/agent/run вернёт 402 (нет денег на балансе).",
    time: "12:01",
  },
  {
    id: "m2",
    role: "assistant",
    text: "Готово. Добавил проверку статуса 402 в AgentChat.tsx — при нехватке баланса показываю тост «Пополните баланс» и блокирую повторную отправку.",
    time: "12:01",
  },
  {
    id: "m3",
    role: "user",
    text: "Покажи стоимость запроса перед запуском.",
    time: "12:03",
  },
  {
    id: "m4",
    role: "assistant",
    text: "Использую POST /api/agent/quote — он считает токены и цену в ₽ до фактического запуска модели. Вывожу смету прямо над полем ввода.",
    time: "12:03",
  },
];
