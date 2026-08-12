import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import Editor from "@monaco-editor/react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  Box,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  Send,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { LoadingButton } from "@/components/ui/loading-button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAutosizeTextarea } from "@/hooks/use-autosize-textarea";
import { useDelayedData } from "@/hooks/use-delayed-data";
import {
  MOCK_CHAT,
  MOCK_FILE_TREE,
  type ChatMessage,
  type FileNode,
} from "@/data/mock";
import { cn } from "@/lib/utils";

function fileIcon(node: FileNode) {
  if (node.type === "folder") return null;
  if (node.language === "json") return FileJson;
  if (node.language === "markdown") return FileText;
  return FileCode2;
}

function flattenFiles(nodes: FileNode[]): FileNode[] {
  const out: FileNode[] = [];
  for (const n of nodes) {
    if (n.type === "file") out.push(n);
    if (n.children) out.push(...flattenFiles(n.children));
  }
  return out;
}

function FileTreeItem({
  node,
  depth,
  activeId,
  openFolders,
  onToggleFolder,
  onOpenFile,
}: {
  node: FileNode;
  depth: number;
  activeId: string | null;
  openFolders: Set<string>;
  onToggleFolder: (id: string) => void;
  onOpenFile: (node: FileNode) => void;
}) {
  const isFolder = node.type === "folder";
  const isOpen = openFolders.has(node.id);
  const Icon = isFolder ? (isOpen ? FolderOpen : Folder) : fileIcon(node) ?? FileCode2;
  const Chevron = isOpen ? ChevronDown : ChevronRight;

  return (
    <div>
      <button
        type="button"
        className={cn(
          "flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs transition-colors",
          "hover:bg-accent",
          !isFolder && activeId === node.id && "bg-accent text-accent-foreground"
        )}
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={() => (isFolder ? onToggleFolder(node.id) : onOpenFile(node))}
      >
        {isFolder ? <Chevron className="size-3.5 shrink-0 text-muted-foreground" /> : <span className="w-3.5" />}
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{node.name}</span>
      </button>
      {isFolder && isOpen && node.children?.map((child) => (
        <FileTreeItem
          key={child.id}
          node={child}
          depth={depth + 1}
          activeId={activeId}
          openFolders={openFolders}
          onToggleFolder={onToggleFolder}
          onOpenFile={onOpenFile}
        />
      ))}
    </div>
  );
}

function IdeSkeleton() {
  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col gap-0 md:flex-row">
      <div className="hidden w-full border-b border-border p-3 md:block md:w-[20%] md:border-b-0 md:border-r">
        <Skeleton className="mb-3 h-4 w-24" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="mb-2 h-5 w-full" style={{ width: `${70 + (i % 3) * 10}%` }} />
        ))}
      </div>
      <div className="flex flex-1 flex-col md:w-[50%]">
        <div className="flex gap-2 border-b border-border p-2">
          <Skeleton className="h-7 w-24" />
          <Skeleton className="h-7 w-20" />
        </div>
        <Skeleton className="m-3 h-full min-h-[200px] flex-1" />
      </div>
      <div className="flex w-full flex-col border-t border-border p-3 md:w-[30%] md:border-l md:border-t-0">
        <Skeleton className="mb-3 h-4 w-28" />
        <Skeleton className="mb-2 h-16 w-[80%] rounded-lg" />
        <Skeleton className="mb-2 ml-auto h-12 w-[70%] rounded-lg" />
        <Skeleton className="mt-auto h-20 w-full" />
      </div>
    </div>
  );
}

export function IdePage() {
  const { resolvedTheme } = useTheme();
  const { data: tree, loading } = useDelayedData(() => MOCK_FILE_TREE, 700);

  const [openFolders, setOpenFolders] = useState<Set<string>>(() => new Set(["src", "src/components"]));
  const [openTabs, setOpenTabs] = useState<FileNode[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [contents, setContents] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<ChatMessage[]>(MOCK_CHAT);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [dockerUp, setDockerUp] = useState(true);
  const [deploying, setDeploying] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<"files" | "editor" | "chat">("editor");

  const chatEndRef = useRef<HTMLDivElement>(null);
  const { ref: textareaRef, resize } = useAutosizeTextarea(1, 6);

  const activeFile = useMemo(
    () => openTabs.find((t) => t.id === activeId) ?? null,
    [openTabs, activeId]
  );

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const openFile = useCallback((node: FileNode) => {
    setOpenTabs((prev) => (prev.some((t) => t.id === node.id) ? prev : [...prev, node]));
    setActiveId(node.id);
    setContents((prev) =>
      prev[node.id] !== undefined ? prev : { ...prev, [node.id]: node.content ?? "" }
    );
    setMobilePanel("editor");
  }, []);

  useEffect(() => {
    if (!tree || openTabs.length > 0) return;
    const files = flattenFiles(tree);
    const first = files.find((f) => f.id === "src/app.tsx") ?? files[0];
    if (first) openFile(first);
  }, [tree, openTabs.length, openFile]);

  function toggleFolder(id: string) {
    setOpenFolders((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function closeTab(id: string, e?: MouseEvent) {
    e?.stopPropagation();
    setOpenTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeId === id) {
        setActiveId(next[next.length - 1]?.id ?? null);
      }
      return next;
    });
  }

  async function handleDeploy() {
    setDeploying(true);
    try {
      await new Promise((r) => setTimeout(r, 1200));
      setDockerUp(true);
      toast.success("Сайт развёрнут для проверки");
    } catch {
      setDockerUp(false);
      toast.error("Ошибка: не удалось развернуть контейнер");
    } finally {
      setDeploying(false);
    }
  }

  async function handleSend() {
    const text = draft.trim();
    if (!text || sending) return;

    setSending(true);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    };
    setMessages((m) => [...m, userMsg]);
    setDraft("");
    requestAnimationFrame(resize);

    try {
      await new Promise((r) => setTimeout(r, 1100));
      const reply: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: activeFile
          ? `Принял задачу по «${activeFile.name}». Могу предложить diff или правку прямо в редакторе.`
          : "Открой файл в редакторе — так я смогу точнее предложить изменения.",
        createdAt: new Date().toISOString(),
      };
      setMessages((m) => [...m, reply]);
      toast.success("Ответ ИИ получен");
    } catch {
      toast.error("Ошибка: файл не найден");
    } finally {
      setSending(false);
    }
  }

  if (loading || !tree) {
    return (
      <div className="flex min-h-dvh flex-col bg-background">
        <IdeNavbar dockerUp={dockerUp} deploying={deploying} onDeploy={handleDeploy} />
        <IdeSkeleton />
      </div>
    );
  }

  const fileTreePanel = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-border px-3 py-2 text-xs font-medium text-muted-foreground">
        Файлы проекта
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {tree.map((node) => (
          <FileTreeItem
            key={node.id}
            node={node}
            depth={0}
            activeId={activeId}
            openFolders={openFolders}
            onToggleFolder={toggleFolder}
            onOpenFile={openFile}
          />
        ))}
      </div>
    </div>
  );

  const editorPanel = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 overflow-x-auto border-b border-border bg-muted/30 px-1">
        {openTabs.length === 0 && (
          <span className="px-3 py-2 text-xs text-muted-foreground">Откройте файл слева</span>
        )}
        {openTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveId(tab.id)}
            className={cn(
              "group flex max-w-[180px] shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-xs transition-colors",
              activeId === tab.id
                ? "border-primary bg-background text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            <span className="truncate">{tab.name}</span>
            <span
              role="button"
              tabIndex={0}
              aria-label={`Закрыть ${tab.name}`}
              className="rounded p-0.5 opacity-60 hover:bg-accent hover:opacity-100"
              onClick={(e) => closeTab(tab.id, e)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") closeTab(tab.id);
              }}
            >
              <X className="size-3" />
            </span>
          </button>
        ))}
      </div>
      <div className="monaco-shell min-h-0 flex-1">
        {activeFile ? (
          <Editor
            height="100%"
            theme={resolvedTheme === "dark" ? "vs-dark" : "light"}
            language={activeFile.language === "markdown" ? "markdown" : activeFile.language === "json" ? "json" : "typescript"}
            value={contents[activeFile.id] ?? ""}
            onChange={(v) =>
              setContents((prev) => ({ ...prev, [activeFile.id]: v ?? "" }))
            }
            options={{
              fontSize: 13,
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              padding: { top: 12 },
              automaticLayout: true,
              wordWrap: "on",
            }}
            loading={<Skeleton className="m-4 h-[80%] w-[95%]" />}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Выберите файл в дереве
          </div>
        )}
      </div>
    </div>
  );

  const chatPanel = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-border px-3 py-2 text-xs font-medium text-muted-foreground">
        Чат с ИИ-агентом
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={cn("flex", msg.role === "user" ? "justify-end" : "justify-start")}
          >
            <div
              className={cn(
                "max-w-[90%] rounded-lg px-3 py-2 text-sm leading-relaxed",
                msg.role === "user"
                  ? "bg-chat-user text-foreground"
                  : "bg-chat-ai text-foreground"
              )}
            >
              {msg.content}
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex justify-start">
            <div className="rounded-lg bg-chat-ai px-3 py-2">
              <div className="flex gap-1">
                <span className="size-1.5 animate-pulse rounded-full bg-muted-foreground" />
                <span className="size-1.5 animate-pulse rounded-full bg-muted-foreground [animation-delay:150ms]" />
                <span className="size-1.5 animate-pulse rounded-full bg-muted-foreground [animation-delay:300ms]" />
              </div>
            </div>
          </div>
        )}
        <div ref={chatEndRef} />
      </div>
      <div className="border-t border-border p-3">
        <div className="flex items-end gap-2">
          <Textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              resize();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder="Запрос к агенту…"
            className="min-h-[40px] flex-1 py-2"
            rows={1}
            disabled={sending}
          />
          <LoadingButton
            size="icon"
            loading={sending}
            aria-label="Отправить"
            onClick={() => void handleSend()}
            disabled={!draft.trim()}
          >
            <Send />
          </LoadingButton>
        </div>
        <p className="mt-1.5 text-[10px] text-muted-foreground">Enter — отправить · Shift+Enter — новая строка</p>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      <IdeNavbar dockerUp={dockerUp} deploying={deploying} onDeploy={handleDeploy} />

      {/* Mobile panel switcher */}
      <div className="flex border-b border-border md:hidden">
        {(
          [
            ["files", "Файлы"],
            ["editor", "Код"],
            ["chat", "Чат"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={cn(
              "flex-1 py-2 text-xs font-medium transition-colors",
              mobilePanel === id ? "border-b-2 border-primary text-foreground" : "text-muted-foreground"
            )}
            onClick={() => setMobilePanel(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Desktop: 20% / 50% / 30% */}
      <div className="hidden min-h-0 flex-1 md:flex">
        <div className="w-[20%] min-w-0 border-r border-border">{fileTreePanel}</div>
        <div className="w-[50%] min-w-0">{editorPanel}</div>
        <div className="w-[30%] min-w-0 border-l border-border">{chatPanel}</div>
      </div>

      {/* Mobile: one panel */}
      <div className="min-h-0 flex-1 md:hidden">
        {mobilePanel === "files" && fileTreePanel}
        {mobilePanel === "editor" && editorPanel}
        {mobilePanel === "chat" && chatPanel}
      </div>
    </div>
  );
}

function IdeNavbar({
  dockerUp,
  deploying,
  onDeploy,
}: {
  dockerUp: boolean;
  deploying: boolean;
  onDeploy: () => void;
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 md:px-4">
      <Link to="/" className="shrink-0 text-sm font-semibold tracking-tight text-foreground">
        NeoBrain <span className="font-normal text-muted-foreground">IDE</span>
      </Link>
      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span
            className={cn(
              "size-2 rounded-full",
              dockerUp ? "bg-success" : "bg-destructive"
            )}
            title={dockerUp ? "Docker: online" : "Docker: offline"}
          />
          <Box className="hidden size-3.5 sm:block" />
          <span className="hidden sm:inline">{dockerUp ? "Docker online" : "Docker offline"}</span>
        </div>
        <LoadingButton
          size="sm"
          loading={deploying}
          loadingText="Деплой…"
          onClick={onDeploy}
          className="max-w-[200px] truncate sm:max-w-none"
        >
          <span className="truncate">Развернуть сайт для проверки</span>
        </LoadingButton>
        <ThemeToggle />
      </div>
    </header>
  );
}
