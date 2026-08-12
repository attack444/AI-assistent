"use client";

import * as React from "react";
import { IdeNavbar } from "@/components/ide/navbar";
import { FileTree } from "@/components/ide/file-tree";
import { FileTabs } from "@/components/ide/file-tabs";
import { CodeEditor } from "@/components/ide/code-editor";
import { AiChat } from "@/components/ide/ai-chat";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import {
  delay,
  flattenFiles,
  MOCK_FILE_TREE,
  type ChatMessage,
  type FileNode,
} from "@/lib/mock-data";
import { cn } from "@/lib/utils";

type MobilePanel = "files" | "editor" | "chat";

export function IdeWorkspace() {
  const [loading, setLoading] = React.useState(true);
  const [tree, setTree] = React.useState<FileNode[]>([]);
  const [tabs, setTabs] = React.useState<FileNode[]>([]);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [contents, setContents] = React.useState<Record<string, string>>({});
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [dockerUp] = React.useState(true);
  const [mobilePanel, setMobilePanel] = React.useState<MobilePanel>("editor");

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await delay(1000);
        if (cancelled) return;
        setTree(MOCK_FILE_TREE);
        const files = flattenFiles(MOCK_FILE_TREE);
        const map: Record<string, string> = {};
        for (const f of files) map[f.id] = f.content ?? "";
        setContents(map);
        const first = files[0];
        if (first) {
          setTabs([first]);
          setActiveId(first.id);
        }
        setMessages([
          {
            id: "welcome",
            role: "assistant",
            content:
              "Привет! Я агент NeoBrain. Откройте файл слева и опишите задачу — подготовлю правки и подскажу, как проверить сайт в Docker.",
            createdAt: new Date().toISOString(),
          },
        ]);
      } catch {
        toast.error("Ошибка: файл не найден");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const activeFile = tabs.find((t) => t.id === activeId) ?? null;

  const openFile = (node: FileNode) => {
    setTabs((prev) => {
      if (prev.some((t) => t.id === node.id)) return prev;
      return [...prev, node];
    });
    setActiveId(node.id);
    setMobilePanel("editor");
  };

  const closeTab = (id: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeId === id) {
        setActiveId(next[next.length - 1]?.id ?? null);
      }
      return next;
    });
  };

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background">
      <IdeNavbar
        dockerUp={dockerUp}
        onToggleMobilePanel={() =>
          setMobilePanel((p) =>
            p === "files" ? "editor" : p === "editor" ? "chat" : "files"
          )
        }
      />

      {/* Mobile panel switcher */}
      <div className="flex gap-1 border-b border-border p-2 lg:hidden">
        {(
          [
            ["files", "Файлы"],
            ["editor", "Код"],
            ["chat", "Чат"],
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            variant={mobilePanel === id ? "default" : "outline"}
            className="flex-1"
            onClick={() => setMobilePanel(id)}
          >
            {label}
          </Button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Left: 20% file tree */}
        <div
          className={cn(
            "h-full min-h-0 w-full shrink-0 flex-col lg:w-[20%]",
            mobilePanel === "files" ? "flex" : "hidden lg:flex"
          )}
        >
          <FileTree
            tree={tree}
            activeId={activeId}
            onSelect={openFile}
            loading={loading}
          />
        </div>

        {/* Center: 50% editor */}
        <div
          className={cn(
            "min-h-0 min-w-0 flex-1 flex-col lg:w-[50%]",
            mobilePanel === "editor" ? "flex" : "hidden lg:flex"
          )}
        >
          <FileTabs
            tabs={tabs}
            activeId={activeId}
            onSelect={setActiveId}
            onClose={closeTab}
          />
          <div className="relative min-h-0 flex-1">
            <div className="absolute inset-0">
              <CodeEditor
                fileName={activeFile?.name ?? null}
                value={activeId ? contents[activeId] ?? "" : ""}
                onChange={(v) => {
                  if (!activeId) return;
                  setContents((prev) => ({ ...prev, [activeId]: v }));
                }}
              />
            </div>
          </div>
        </div>

        {/* Right: 30% chat */}
        <div
          className={cn(
            "min-h-0 w-full shrink-0 flex-col lg:w-[30%]",
            mobilePanel === "chat" ? "flex" : "hidden lg:flex"
          )}
        >
          <AiChat initialMessages={messages} loading={loading} />
        </div>
      </div>
    </div>
  );
}
