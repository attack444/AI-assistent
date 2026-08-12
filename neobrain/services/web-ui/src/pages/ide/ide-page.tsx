import { useState } from "react";
import { toast } from "sonner";
import { FolderTree, MessageSquare, PanelsTopLeft } from "lucide-react";

import { ChatPanel } from "@/components/ide/chat-panel";
import { CodeEditor } from "@/components/ide/code-editor";
import { EditorTabs } from "@/components/ide/editor-tabs";
import { FileTree } from "@/components/ide/file-tree";
import { IdeNavbar } from "@/components/ide/ide-navbar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  fileContents,
  fileTree,
  initialChatMessages,
  type ChatMessage,
  type FileNode,
} from "@/lib/ide-mock-data";

function findLanguage(tree: FileNode[], path: string): string | undefined {
  for (const node of tree) {
    if (node.path === path) return node.language;
    if (node.children) {
      const found = findLanguage(node.children, path);
      if (found) return found;
    }
  }
  return undefined;
}

export function IdePage() {
  const [openPaths, setOpenPaths] = useState<string[]>([
    "src/app.tsx",
    "src/components/AgentChat.tsx",
  ]);
  const [activePath, setActivePath] = useState("src/app.tsx");
  const [contents, setContents] = useState<Record<string, string>>(
    fileContents,
  );
  const [messages, setMessages] = useState<ChatMessage[]>(initialChatMessages);

  function openFile(path: string) {
    setOpenPaths((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setActivePath(path);
  }

  function closeFile(path: string) {
    setOpenPaths((prev) => {
      const next = prev.filter((p) => p !== path);
      if (activePath === path) {
        setActivePath(next[next.length - 1] ?? "");
      }
      return next;
    });
  }

  async function handleSendToAgent(text: string) {
    const userMessage: ChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      text,
      time: new Date().toLocaleTimeString("ru-RU", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };
    setMessages((prev) => [...prev, userMessage]);

    await new Promise((resolve) => setTimeout(resolve, 1100));

    const assistantMessage: ChatMessage = {
      id: `a_${Date.now()}`,
      role: "assistant",
      text: `Принял задачу по файлу ${activePath || "проекта"}. Подготовил diff и применил правку — проверьте редактор.`,
      time: new Date().toLocaleTimeString("ru-RU", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };
    setMessages((prev) => [...prev, assistantMessage]);
    toast.success("Ответ от ИИ-агента получен");
  }

  const activeLanguage = findLanguage(fileTree, activePath);

  const filesColumn = (
    <FileTree tree={fileTree} activePath={activePath} onSelectFile={openFile} />
  );

  const editorColumn = (
    <div className="flex h-full flex-col">
      <EditorTabs
        openPaths={openPaths}
        activePath={activePath}
        onSelect={setActivePath}
        onClose={closeFile}
      />
      {activePath ? (
        <CodeEditor
          value={contents[activePath] ?? ""}
          onChange={(value) =>
            setContents((prev) => ({ ...prev, [activePath]: value }))
          }
          language={activeLanguage}
        />
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          Откройте файл из дерева слева
        </div>
      )}
    </div>
  );

  const chatColumn = (
    <ChatPanel messages={messages} onSend={handleSendToAgent} />
  );

  return (
    <div className="flex h-screen flex-col bg-background">
      <IdeNavbar />

      {/* Десктоп: 3 гибкие колонки 20% / 50% / 30% */}
      <div className="hidden flex-1 overflow-hidden md:grid md:grid-cols-[2fr_5fr_3fr]">
        <div className="overflow-y-auto border-r border-border bg-sidebar">
          {filesColumn}
        </div>
        <div className="overflow-hidden">{editorColumn}</div>
        <div className="overflow-hidden border-l border-border">
          {chatColumn}
        </div>
      </div>

      {/* Мобильные/планшетные экраны: переключение вкладками, чтобы ничего
          не вылезало за пределы экрана (iPhone 14 и уже) */}
      <div className="flex-1 overflow-hidden md:hidden">
        <Tabs defaultValue="editor" className="h-full">
          <TabsList className="mx-3 mt-2 grid w-auto grid-cols-3">
            <TabsTrigger value="files">
              <FolderTree /> Файлы
            </TabsTrigger>
            <TabsTrigger value="editor">
              <PanelsTopLeft /> Редактор
            </TabsTrigger>
            <TabsTrigger value="chat">
              <MessageSquare /> ИИ-чат
            </TabsTrigger>
          </TabsList>
          <TabsContent
            value="files"
            className="h-[calc(100%-3.25rem)] overflow-y-auto bg-sidebar"
          >
            {filesColumn}
          </TabsContent>
          <TabsContent
            value="editor"
            className="h-[calc(100%-3.25rem)] overflow-hidden"
          >
            {editorColumn}
          </TabsContent>
          <TabsContent
            value="chat"
            className="h-[calc(100%-3.25rem)] overflow-hidden"
          >
            {chatColumn}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
