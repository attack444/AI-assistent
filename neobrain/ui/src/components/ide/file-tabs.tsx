"use client";

import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FileNode } from "@/lib/mock-data";

export function FileTabs({
  tabs,
  activeId,
  onSelect,
  onClose,
}: {
  tabs: FileNode[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
}) {
  if (tabs.length === 0) {
    return (
      <div className="flex h-10 items-center border-b border-border bg-muted/30 px-3 text-xs text-muted-foreground">
        Откройте файл в дереве слева
      </div>
    );
  }

  return (
    <div className="flex h-10 items-stretch gap-0 overflow-x-auto border-b border-border bg-muted/20">
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <div
            key={tab.id}
            className={cn(
              "group flex min-w-0 shrink-0 items-center gap-1 border-r border-border px-3 text-xs transition-colors",
              active
                ? "bg-background text-foreground"
                : "bg-transparent text-muted-foreground hover:bg-background/60 hover:text-foreground"
            )}
          >
            <button
              type="button"
              className="max-w-[140px] truncate py-2"
              onClick={() => onSelect(tab.id)}
            >
              {tab.name}
            </button>
            <button
              type="button"
              aria-label={`Закрыть ${tab.name}`}
              className="rounded p-0.5 opacity-60 transition-opacity hover:bg-muted hover:opacity-100"
              onClick={(e) => {
                e.stopPropagation();
                onClose(tab.id);
              }}
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
