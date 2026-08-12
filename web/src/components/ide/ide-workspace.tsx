"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FilesIcon, MessagesSquareIcon, SquareCodeIcon } from "lucide-react";
import { toast } from "sonner";

import { AiChat } from "@/components/ide/ai-chat";
import { CodeEditor } from "@/components/ide/code-editor";
import { EditorTabs } from "@/components/ide/editor-tabs";
import { FileTree } from "@/components/ide/file-tree";
import { IdeNavbar } from "@/components/ide/ide-navbar";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApi } from "@/hooks/use-api";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useMediaQuery } from "@/hooks/use-media-query";
import { languageFromPath } from "@/lib/highlight";
import type { DockerStatus, FileNode } from "@/lib/types";

const DEFAULT_OPEN = ["components/lead-form.tsx", "app/(marketing)/page.tsx"];

interface WorkspacePayload {
  tree: FileNode[];
  contents: Record<string, string>;
}

export function IdeWorkspace() {
  const { data, isLoading, error } = useApi<WorkspacePayload>("/api/ide/files");

  // Only one of the two layouts may be mounted: the explorer, editor and chat
  // each own local state, and duplicating them would also duplicate their
  // landmarks for assistive technology.
  const isDesktop = useMediaQuery("(min-width: 1024px)");

  const [openPaths, setOpenPaths] = useState<string[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [buffers, setBuffers] = useState<Record<string, string>>({});

  const [dockerStatus, setDockerStatus] = useState<DockerStatus>("stopped");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const filesByPath = useMemo(() => indexFiles(data?.tree ?? []), [data]);

  // Seed the session with a couple of tabs the first time the project arrives.
  // Done during render so the editor never flashes its empty state.
  const [seeded, setSeeded] = useState<WorkspacePayload | null>(null);
  if (data && seeded !== data) {
    const available = DEFAULT_OPEN.filter((path) => path in data.contents);
    setSeeded(data);
    setOpenPaths(available);
    setActivePath(available[0] ?? null);
  }

  const dirtyPaths = useMemo(() => {
    if (!data) return new Set<string>();
    return new Set(
      Object.keys(buffers).filter((path) => buffers[path] !== data.contents[path])
    );
  }, [buffers, data]);

  const openFile = useCallback((node: FileNode) => {
    if (node.type !== "file") return;
    setOpenPaths((current) =>
      current.includes(node.path) ? current : [...current, node.path]
    );
    setActivePath(node.path);
  }, []);

  const closeFile = useCallback(
    (path: string) => {
      const index = openPaths.indexOf(path);
      if (index === -1) return;

      const next = openPaths.filter((item) => item !== path);
      setOpenPaths(next);

      // Closing the focused tab hands focus to its right-hand neighbour, or to
      // the left-hand one when it was last — the same rule as VS Code.
      if (activePath === path) {
        setActivePath(next[index] ?? next[index - 1] ?? null);
      }
    },
    [activePath, openPaths]
  );

  const deploy = useAsyncAction(
    async () => {
      setDockerStatus("starting");

      try {
        const response = await fetch("/api/ide/deploy", { method: "POST" });
        const payload = (await response.json()) as {
          url?: string;
          message?: string;
        };

        if (!response.ok || !payload.url) {
          throw new Error(payload.message ?? "Контейнер не поднялся");
        }

        setDockerStatus("running");
        setPreviewUrl(payload.url);
        return payload.url;
      } catch (cause) {
        setDockerStatus("stopped");
        throw cause;
      }
    },
    {
      pending: "Собираем образ и поднимаем контейнер…",
      success: (url) => `Превью готово: ${url}`,
      error: (cause) =>
        `Ошибка деплоя: ${cause instanceof Error ? cause.message : "контейнер не поднялся"}`,
    }
  );

  useEffect(() => {
    if (error) toast.error(`Не удалось открыть проект: ${error}`);
  }, [error]);

  const activeContent =
    activePath !== null
      ? (buffers[activePath] ?? data?.contents[activePath] ?? "")
      : "";

  const openFiles = openPaths
    .map((path) => filesByPath.get(path))
    .filter((node): node is FileNode => Boolean(node));

  const explorer = (
    <FileTree
      nodes={data?.tree ?? []}
      activePath={activePath}
      dirtyPaths={dirtyPaths}
      onOpen={openFile}
      isLoading={isLoading}
    />
  );

  const editor = (
    <div className="flex h-full min-h-0 flex-col bg-card">
      {isLoading ? (
        <EditorSkeleton />
      ) : openFiles.length === 0 ? (
        <EmptyEditor />
      ) : (
        <>
          <EditorTabs
            files={openFiles}
            activePath={activePath}
            dirtyPaths={dirtyPaths}
            onSelect={setActivePath}
            onClose={closeFile}
          />
          <CodeEditor
            key={activePath}
            value={activeContent}
            language={languageFromPath(activePath ?? "")}
            onChange={(next) =>
              setBuffers((current) =>
                activePath ? { ...current, [activePath]: next } : current
              )
            }
          />
        </>
      )}
    </div>
  );

  const chat = <AiChat activePath={activePath} isLoading={isLoading} />;

  return (
    <div className="flex h-svh min-h-0 flex-col overflow-hidden">
      <IdeNavbar
        status={dockerStatus}
        previewUrl={previewUrl}
        isDeploying={deploy.isPending}
        onDeploy={() => void deploy.run()}
      />

      {/* Desktop: three flexible columns at 20 / 50 / 30. */}
      {isDesktop !== false && (
        <div className="hidden min-h-0 flex-1 lg:block">
          <ResizablePanelGroup orientation="horizontal">
            <ResizablePanel defaultSize="20" minSize="14" className="min-w-0">
              <div className="flex h-full min-h-0 flex-col bg-sidebar">
                <header className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
                  <span className="text-xs font-medium">Проводник</span>
                  <span className="ml-auto truncate font-mono text-[11px] text-muted-foreground">
                    sunduk-studio
                  </span>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto">{explorer}</div>
              </div>
            </ResizablePanel>

            <ResizableHandle withHandle />

            <ResizablePanel defaultSize="50" minSize="28" className="min-w-0">
              {editor}
            </ResizablePanel>

            <ResizableHandle withHandle />

            <ResizablePanel defaultSize="30" minSize="20" className="min-w-0">
              {chat}
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
      )}

      {/* Mobile and tablet: the same three panes, one at a time. */}
      {isDesktop !== true && (
        <Tabs
          defaultValue="editor"
          className="flex min-h-0 flex-1 flex-col gap-0 lg:hidden"
        >
          <TabsList
            variant="line"
            className="h-10 w-full shrink-0 justify-stretch rounded-none border-b px-2"
          >
            <TabsTrigger value="files">
              <FilesIcon data-icon="inline-start" />
              Файлы
            </TabsTrigger>
            <TabsTrigger value="editor">
              <SquareCodeIcon data-icon="inline-start" />
              Редактор
            </TabsTrigger>
            <TabsTrigger value="chat">
              <MessagesSquareIcon data-icon="inline-start" />
              Чат
            </TabsTrigger>
          </TabsList>

          <TabsContent
            value="files"
            className="min-h-0 flex-1 overflow-y-auto bg-sidebar data-[state=inactive]:hidden"
          >
            {explorer}
          </TabsContent>
          <TabsContent
            value="editor"
            className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
          >
            {editor}
          </TabsContent>
          <TabsContent
            value="chat"
            className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
          >
            {chat}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function EditorSkeleton() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b bg-muted/30 px-3">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-3.5 w-24" />
      </div>
      <div className="flex-1 space-y-2 p-4">
        {[64, 40, 76, 52, 84, 33, 60, 70, 45, 58, 38, 66].map((width, index) => (
          <Skeleton
            key={index}
            className="h-3.5"
            style={{ width: `${width}%` }}
          />
        ))}
      </div>
    </div>
  );
}

function EmptyEditor() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
      <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
        <SquareCodeIcon className="size-5" />
      </span>
      <p className="text-sm font-medium">Файл не открыт</p>
      <p className="max-w-xs text-xs text-muted-foreground">
        Выберите файл в проводнике слева, чтобы начать редактирование.
      </p>
    </div>
  );
}

function indexFiles(nodes: FileNode[], map = new Map<string, FileNode>()) {
  for (const node of nodes) {
    if (node.type === "file") map.set(node.path, node);
    if (node.children) indexFiles(node.children, map);
  }
  return map;
}
