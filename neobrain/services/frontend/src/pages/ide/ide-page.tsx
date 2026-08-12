import { useState } from "react";
import { FolderTree, MessageSquare, SquareCode } from "lucide-react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fileTree, type FileNode } from "@/data/mock-ide";
import { IdeNavbar } from "@/pages/ide/ide-navbar";
import { FileTree } from "@/pages/ide/file-tree";
import { CodeEditorPanel } from "@/pages/ide/code-editor-panel";
import { AiChatPanel } from "@/pages/ide/ai-chat-panel";

const initialFile = fileTree
  .flatMap((n) => (n.type === "file" ? [n] : n.children.filter((c) => c.type === "file")))
  .at(0) as FileNode | undefined;

/**
 * ИИ-среда разработки: файловое дерево (20%) · редактор с вкладками (50%) ·
 * чат с ИИ-агентом (30%). На десктопе — 3 гибкие колонки, на мобильных —
 * переключение через вкладки, чтобы ничего не вылезало за пределы экрана.
 */
export function IdePage() {
  const [openFiles, setOpenFiles] = useState<FileNode[]>(initialFile ? [initialFile] : []);
  const [activePath, setActivePath] = useState<string | null>(initialFile?.path ?? null);

  function handleOpenFile(file: FileNode) {
    setOpenFiles((prev) => (prev.some((f) => f.path === file.path) ? prev : [...prev, file]));
    setActivePath(file.path);
  }

  function handleCloseTab(path: string) {
    setOpenFiles((prev) => {
      const next = prev.filter((f) => f.path !== path);
      if (activePath === path) {
        setActivePath(next.at(-1)?.path ?? null);
      }
      return next;
    });
  }

  function handleChangeContent(path: string, content: string) {
    setOpenFiles((prev) => prev.map((f) => (f.path === path ? { ...f, content } : f)));
  }

  const fileTreeEl = (
    <div className="h-full overflow-y-auto thin-scrollbar">
      <div className="flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        <FolderTree className="size-3.5" /> Проект
      </div>
      <FileTree nodes={fileTree} activePath={activePath ?? ""} onOpenFile={handleOpenFile} />
    </div>
  );

  const editorEl = (
    <CodeEditorPanel
      openFiles={openFiles}
      activePath={activePath}
      onSelectTab={setActivePath}
      onCloseTab={handleCloseTab}
      onChange={handleChangeContent}
    />
  );

  const chatEl = <AiChatPanel />;

  return (
    <div className="flex h-svh flex-col overflow-hidden bg-background">
      <IdeNavbar />

      {/* Десктоп (>= lg): три гибкие колонки 20% / 50% / 30%. */}
      <div className="hidden min-h-0 flex-1 lg:flex">
        <aside className="w-[20%] min-w-[200px] shrink-0 border-r bg-muted/20">
          {fileTreeEl}
        </aside>
        <main className="w-[50%] min-w-0 flex-1 border-r">{editorEl}</main>
        <aside className="w-[30%] min-w-[280px] shrink-0">{chatEl}</aside>
      </div>

      {/* Мобильные/планшеты (< lg): переключение вкладками, без горизонтального вылета. */}
      <Tabs defaultValue="editor" className="min-h-0 flex-1 gap-0 lg:hidden">
        <TabsList className="w-full shrink-0 rounded-none border-b bg-transparent p-0">
          <TabsTrigger value="files" className="gap-1.5 rounded-none">
            <FolderTree className="size-4" /> Файлы
          </TabsTrigger>
          <TabsTrigger value="editor" className="gap-1.5 rounded-none">
            <SquareCode className="size-4" /> Редактор
          </TabsTrigger>
          <TabsTrigger value="chat" className="gap-1.5 rounded-none">
            <MessageSquare className="size-4" /> Чат
          </TabsTrigger>
        </TabsList>
        <TabsContent
          value="files"
          className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-muted/20"
        >
          {fileTreeEl}
        </TabsContent>
        <TabsContent value="editor" className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {editorEl}
        </TabsContent>
        <TabsContent value="chat" className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {chatEl}
        </TabsContent>
      </Tabs>
    </div>
  );
}
