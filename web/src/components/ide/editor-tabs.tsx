"use client";

import type { MouseEvent } from "react";
import { XIcon } from "lucide-react";

import { FileTypeIconFor } from "@/components/ide/file-icon";
import type { FileNode } from "@/lib/types";
import { cn } from "@/lib/utils";

interface EditorTabsProps {
  files: FileNode[];
  activePath: string | null;
  dirtyPaths: Set<string>;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
}

export function EditorTabs({
  files,
  activePath,
  dirtyPaths,
  onSelect,
  onClose,
}: EditorTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="Открытые файлы"
      className="flex shrink-0 items-stretch overflow-x-auto border-b bg-muted/30"
    >
      {files.map((file) => {
        const active = file.path === activePath;
        const dirty = dirtyPaths.has(file.path);

        function handleClose(event: MouseEvent) {
          event.stopPropagation();
          onClose(file.path);
        }

        return (
          <div
            key={file.path}
            role="tab"
            tabIndex={0}
            aria-selected={active}
            onClick={() => onSelect(file.path)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect(file.path);
              }
            }}
            title={file.path}
            className={cn(
              "group/tab relative flex shrink-0 cursor-pointer items-center gap-1.5 border-r py-1.5 pr-1.5 pl-3 text-xs transition-colors",
              "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              active
                ? "bg-card text-foreground before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-primary"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
            )}
          >
            <FileTypeIconFor language={file.language} className="size-3.5" />
            <span className="max-w-40 truncate">{file.name}</span>
            {dirty && (
              <span
                aria-hidden
                className="size-1.5 shrink-0 rounded-full bg-primary"
              />
            )}
            <button
              type="button"
              onClick={handleClose}
              onPointerDown={(event) => event.stopPropagation()}
              aria-label={`Закрыть ${file.name}`}
              className={cn(
                "grid size-6 shrink-0 place-items-center rounded-md transition-colors",
                "text-muted-foreground hover:bg-foreground/10 hover:text-foreground",
                "focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              )}
            >
              <XIcon className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
