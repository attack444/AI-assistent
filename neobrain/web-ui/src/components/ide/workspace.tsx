"use client";

import * as React from "react";
import { toast } from "sonner";
import { IdeNavbar } from "@/components/ide/navbar";
import { FileTree, FileTreeSkeleton } from "@/components/ide/file-tree";
import {
  CodeEditor,
  nodeToTab,
  type OpenTab,
} from "@/components/ide/code-editor";
import { AiChat } from "@/components/ide/ai-chat";
import {
  MOCK_FILE_TREE,
  type ChatMessage,
  type IdeFileNode,
} from "@/lib/mock-data";
import { cn } from "@/lib/utils";

const INITIAL_CHAT: ChatMessage[] = [
  {
    id: "welcome",
    role: "assistant",
    content:
      "Привет! Я ИИ-агент NeoBrain. Откройте файл слева и опишите, что нужно изменить.",
    createdAt: new Date().toISOString(),
  },
];

export function IdeWorkspace() {
  const [booting, setBooting] = React.useState(true);
  const [tree, setTree] = React.useState<IdeFileNode[]>([]);
  const [tabs, setTabs] = React.useState<OpenTab[]>([]);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [mobilePane, setMobilePane] = React.useState<"files" | "editor" | "chat">(
    "editor"
  );
  const dockerOnline = true;

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      await new Promise((r) => setTimeout(r, 850));
      if (cancelled) return;
      setTree(MOCK_FILE_TREE);
      const firstFile = MOCK_FILE_TREE[0]?.children?.[0]?.children?.[0];
      if (firstFile) {
        const tab = nodeToTab(firstFile);
        setTabs([tab]);
        setActiveId(tab.id);
      }
      setBooting(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const onSelectFile = (node: IdeFileNode) => {
    if (node.type !== "file") return;
    setTabs((prev) => {
      if (prev.some((t) => t.id === node.id)) return prev;
      return [...prev, nodeToTab(node)];
    });
    setActiveId(node.id);
    setMobilePane("editor");
    toast.success(`Открыт файл ${node.name}`);
  };

  const onCloseTab = (id: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeId === id) {
        setActiveId(next[next.length - 1]?.id ?? null);
      }
      return next;
    });
  };

  const onChange = (id: string, value: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === id ? { ...t, content: value } : t))
    );
  };

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background">
      <IdeNavbar dockerOnline={dockerOnline} />

      {/* Mobile pane switcher — iPhone 14 friendly */}
      <div className="flex shrink-0 border-b border-border lg:hidden">
        {(
          [
            ["files", "Файлы"],
            ["editor", "Код"],
            ["chat", "Чат"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMobilePane(key)}
            className={cn(
              "flex-1 px-3 py-2 text-xs font-medium transition-colors",
              mobilePane === key
                ? "border-b-2 border-primary text-foreground"
                : "text-muted-foreground"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[20%_50%_30%]">
        {/* File tree — 20% */}
        <section
          className={cn(
            "min-h-0 border-r border-border bg-sidebar",
            mobilePane === "files" ? "flex flex-col" : "hidden lg:flex lg:flex-col"
          )}
        >
          {booting ? (
            <FileTreeSkeleton />
          ) : (
            <FileTree
              tree={tree}
              activeId={activeId}
              onSelect={onSelectFile}
            />
          )}
        </section>

        {/* Editor — 50% */}
        <section
          className={cn(
            "min-h-0 min-w-0 border-r border-border",
            mobilePane === "editor" ? "flex flex-col" : "hidden lg:flex lg:flex-col"
          )}
        >
          <CodeEditor
            tabs={tabs}
            activeId={activeId}
            onSelectTab={setActiveId}
            onCloseTab={onCloseTab}
            onChange={onChange}
          />
        </section>

        {/* AI chat — 30% */}
        <section
          className={cn(
            "min-h-0 bg-background",
            mobilePane === "chat" ? "flex flex-col" : "hidden lg:flex lg:flex-col"
          )}
        >
          <AiChat initialMessages={INITIAL_CHAT} loading={booting} />
        </section>
      </div>
    </div>
  );
}
