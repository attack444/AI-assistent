"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import type { IdeFileNode } from "@/lib/mock-data";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => <EditorSkeleton />,
});

export type OpenTab = {
  id: string;
  name: string;
  language: string;
  content: string;
};

function languageFromFile(node: IdeFileNode) {
  if (node.name.endsWith(".tsx") || node.name.endsWith(".jsx")) return "typescript";
  if (node.language === "typescript") return "typescript";
  if (node.name.endsWith(".ts")) return "typescript";
  if (node.name.endsWith(".json")) return "json";
  if (node.name.endsWith(".md")) return "markdown";
  if (node.name.endsWith(".css")) return "css";
  if (node.language) return node.language;
  return "plaintext";
}

export function nodeToTab(node: IdeFileNode): OpenTab {
  return {
    id: node.id,
    name: node.name,
    language: languageFromFile(node),
    content: node.content ?? "",
  };
}

export function EditorSkeleton() {
  return (
    <div className="flex h-full flex-col gap-2 p-4">
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-2/5" />
      <Skeleton className="mt-4 h-4 w-5/6" />
      <Skeleton className="h-4 w-1/3" />
    </div>
  );
}

export function CodeEditor({
  tabs,
  activeId,
  onSelectTab,
  onCloseTab,
  onChange,
}: {
  tabs: OpenTab[];
  activeId: string | null;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onChange: (id: string, value: string) => void;
}) {
  const active = tabs.find((t) => t.id === activeId) ?? null;
  const [theme, setTheme] = React.useState<"vs-dark" | "light">("vs-dark");

  React.useEffect(() => {
    const root = document.documentElement;
    const sync = () =>
      setTheme(root.classList.contains("dark") ? "vs-dark" : "light");
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col bg-editor-bg">
      {/* Tabs */}
      <div className="flex shrink-0 items-center gap-0 overflow-x-auto border-b border-editor-line">
        {tabs.length === 0 ? (
          <div className="px-4 py-2 text-xs text-muted-foreground">
            Откройте файл из дерева слева
          </div>
        ) : (
          tabs.map((tab) => {
            const isActive = tab.id === activeId;
            return (
              <div
                key={tab.id}
                className={cn(
                  "group flex shrink-0 items-center gap-1 border-r border-editor-line px-3 py-2 text-xs",
                  isActive
                    ? "bg-background text-foreground"
                    : "bg-transparent text-muted-foreground hover:bg-muted/50"
                )}
              >
                <button
                  type="button"
                  className="max-w-[140px] truncate"
                  onClick={() => onSelectTab(tab.id)}
                >
                  {tab.name}
                </button>
                <button
                  type="button"
                  aria-label={`Закрыть ${tab.name}`}
                  className="rounded p-0.5 opacity-60 transition-opacity hover:bg-muted hover:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Editor body */}
      <div className="min-h-0 flex-1">
        {active ? (
          <MonacoEditor
            height="100%"
            language={active.language}
            theme={theme}
            value={active.content}
            path={active.id}
            onChange={(value) => onChange(active.id, value ?? "")}
            beforeMount={(monaco) => {
              monaco.languages.typescript.typescriptDefaults.setCompilerOptions({
                jsx: monaco.languages.typescript.JsxEmit.ReactJSX,
                allowNonTsExtensions: true,
                target: monaco.languages.typescript.ScriptTarget.ESNext,
                moduleResolution:
                  monaco.languages.typescript.ModuleResolutionKind.NodeJs,
                esModuleInterop: true,
              });
              monaco.languages.typescript.typescriptDefaults.setDiagnosticsOptions({
                noSemanticValidation: true,
                noSyntaxValidation: false,
              });
            }}
            options={{
              fontSize: 13,
              fontFamily: "var(--font-geist-mono), ui-monospace, monospace",
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              padding: { top: 12 },
              automaticLayout: true,
              wordWrap: "on",
              tabSize: 2,
              renderLineHighlight: "line",
              smoothScrolling: true,
            }}
          />
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
            Нет открытых файлов
          </div>
        )}
      </div>
    </div>
  );
}
