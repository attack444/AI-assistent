"use client";

import * as React from "react";
import { toast } from "sonner";
import { IdeNavbar } from "@/components/ide/navbar";
import { FileTree, FileTreeSkeleton } from "@/components/ide/file-tree";
import {
  CodeEditor,
  type OpenTab,
} from "@/components/ide/code-editor";
import { AiChat } from "@/components/ide/ai-chat";
import {
  MOCK_FILE_TREE,
  type ChatMessage,
  type IdeFileNode,
} from "@/lib/mock-data";
import {
  ApiError,
  createProject,
  fetchProjectFile,
  fetchProjectFiles,
  fetchProjects,
  saveProjectFile,
  type Project,
} from "@/lib/api";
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

type Mode = "loading" | "demo" | "empty" | "ready";

export function IdeWorkspace() {
  const [mode, setMode] = React.useState<Mode>("loading");
  const [project, setProject] = React.useState<Project | null>(null);
  const [tree, setTree] = React.useState<IdeFileNode[]>([]);
  const [tabs, setTabs] = React.useState<OpenTab[]>([]);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [mobilePane, setMobilePane] = React.useState<"files" | "editor" | "chat">(
    "editor"
  );

  const loadRealProject = React.useCallback(async () => {
    const projects = await fetchProjects();
    if (projects.length === 0) {
      setMode("empty");
      return;
    }
    const first = projects[0];
    setProject(first);
    const files = await fetchProjectFiles(first.id);
    setTree(files.tree);
    setMode("ready");
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await loadRealProject();
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          // Не авторизован — честный демо-режим на моках, без выдачи их за реальные данные.
          setMode("demo");
          setTree(MOCK_FILE_TREE);
          toast.message("Демо-режим", {
            description: "Войдите в NeoBrain, чтобы открыть свой проект",
          });
        } else {
          setMode("demo");
          setTree(MOCK_FILE_TREE);
          toast.error(
            err instanceof Error ? err.message : "Не удалось загрузить проект"
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadRealProject]);

  const onCreateProject = async () => {
    setCreating(true);
    try {
      await createProject("Мой проект");
      toast.success("Проект создан");
      setMode("loading");
      await loadRealProject();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось создать проект");
    } finally {
      setCreating(false);
    }
  };

  const onSelectFile = async (node: IdeFileNode) => {
    if (node.type !== "file") return;
    setMobilePane("editor");

    if (tabs.some((t) => t.id === node.id)) {
      setActiveId(node.id);
      return;
    }

    if (mode === "demo") {
      const content = node.content ?? "";
      setTabs((prev) => [
        ...prev,
        {
          id: node.id,
          name: node.name,
          language: languageOf(node.name),
          content,
          savedContent: content,
        },
      ]);
      setActiveId(node.id);
      return;
    }

    if (!project) return;
    const placeholder: OpenTab = {
      id: node.id,
      name: node.name,
      language: languageOf(node.name),
      content: "",
    };
    setTabs((prev) => [...prev, placeholder]);
    setActiveId(node.id);
    try {
      const file = await fetchProjectFile(project.id, node.id);
      setTabs((prev) =>
        prev.map((t) =>
          t.id === node.id
            ? { ...t, content: file.content, savedContent: file.content }
            : t
        )
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : `Ошибка: файл ${node.name} не найден`
      );
      setTabs((prev) => prev.filter((t) => t.id !== node.id));
      setActiveId((cur) => (cur === node.id ? null : cur));
    }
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
    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, content: value } : t)));
  };

  const onSave = React.useCallback(
    async (id: string) => {
      const tab = tabs.find((t) => t.id === id);
      if (!tab) return;
      if (mode === "demo") {
        toast.message("Демо-режим", {
          description: "Войдите, чтобы сохранять файлы реального проекта",
        });
        return;
      }
      if (!project) return;
      await saveProjectFile(project.id, tab.id, tab.content);
      setTabs((prev) =>
        prev.map((t) => (t.id === id ? { ...t, savedContent: t.content } : t))
      );
      toast.success(`Сохранено: ${tab.name}`);
    },
    [tabs, mode, project]
  );

  const booting = mode === "loading";

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background">
      <IdeNavbar projectId={mode === "ready" ? project?.id : undefined} />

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

      {mode === "demo" ? (
        <div className="shrink-0 border-b border-warning/40 bg-warning/10 px-4 py-1.5 text-center text-xs text-warning">
          Демо-режим (не авторизован) — файлы не сохраняются
        </div>
      ) : null}

      {mode === "empty" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
            NB
          </div>
          <h1 className="text-lg font-semibold">Пока нет ни одного проекта</h1>
          <p className="max-w-sm text-sm text-muted-foreground">
            Создайте проект, чтобы открыть в IDE его файлы и деплоить изменения.
          </p>
          <button
            type="button"
            disabled={creating}
            onClick={() => void onCreateProject()}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
          >
            {creating ? "Создаю…" : "Создать проект"}
          </button>
        </div>
      ) : (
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
              <FileTree tree={tree} activeId={activeId} onSelect={onSelectFile} />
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
              onSave={onSave}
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
      )}
    </div>
  );
}

function languageOf(name: string) {
  if (name.endsWith(".tsx") || name.endsWith(".ts") || name.endsWith(".jsx"))
    return "typescript";
  if (name.endsWith(".json")) return "json";
  if (name.endsWith(".md")) return "markdown";
  if (name.endsWith(".css")) return "css";
  return "plaintext";
}
