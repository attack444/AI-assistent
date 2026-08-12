import { File, FileJson, FileText, Palette, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import type { FileNode } from "@/data/mock-ide";
import { highlightCode } from "@/pages/ide/syntax-highlight";
import { CodeSurface } from "@/pages/ide/code-surface";

const iconByLanguage: Record<FileNode["language"], LucideIcon> = {
  tsx: File,
  ts: File,
  css: Palette,
  json: FileJson,
  md: FileText,
};

export function CodeEditorPanel({
  openFiles,
  activePath,
  onSelectTab,
  onCloseTab,
  onChange,
}: {
  openFiles: FileNode[];
  activePath: string | null;
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onChange: (path: string, content: string) => void;
}) {
  const activeFile = openFiles.find((f) => f.path === activePath) ?? null;

  return (
    <div className="flex h-full min-w-0 flex-col">
      {/* Вкладки открытых файлов — с крестиком для закрытия. */}
      <div className="flex shrink-0 items-stretch overflow-x-auto border-b bg-muted/40 thin-scrollbar">
        {openFiles.length === 0 && (
          <div className="px-3 py-2 text-xs text-muted-foreground">
            Нет открытых файлов — выберите файл слева.
          </div>
        )}
        {openFiles.map((file) => {
          const Icon = iconByLanguage[file.language];
          const active = file.path === activePath;
          return (
            <div
              key={file.path}
              className={cn(
                "group flex shrink-0 items-center gap-1.5 border-r px-3 py-2 text-sm select-none",
                active
                  ? "bg-background text-foreground"
                  : "text-muted-foreground hover:bg-muted",
              )}
            >
              <button
                type="button"
                className="flex items-center gap-1.5"
                onClick={() => onSelectTab(file.path)}
              >
                <Icon className="size-3.5" />
                <span className="whitespace-nowrap">{file.name}</span>
              </button>
              <button
                type="button"
                aria-label={`Закрыть ${file.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(file.path);
                }}
                className="ml-1 rounded-sm p-0.5 text-muted-foreground opacity-70 hover:bg-destructive/10 hover:text-destructive hover:opacity-100"
              >
                <X className="size-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Область редактора */}
      <div className="min-h-0 flex-1 overflow-auto thin-scrollbar bg-background">
        {activeFile ? (
          <CodeSurface
            value={activeFile.content}
            onValueChange={(content) => onChange(activeFile.path, content)}
            highlightedHtml={highlightCode(activeFile.content, activeFile.language)}
          />
        ) : (
          <div className="flex h-full items-center justify-center p-8 text-center text-sm text-muted-foreground">
            Откройте файл в дереве слева, чтобы начать редактирование.
          </div>
        )}
      </div>

      {activeFile && (
        <div className="flex shrink-0 items-center justify-between border-t bg-muted/40 px-3 py-1 text-xs text-muted-foreground">
          <span className="truncate">{activeFile.path}</span>
          <span className="uppercase">{activeFile.language}</span>
        </div>
      )}
    </div>
  );
}
