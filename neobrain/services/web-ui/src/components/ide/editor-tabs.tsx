import { X } from "lucide-react";

import { cn } from "@/lib/utils";

export function EditorTabs({
  openPaths,
  activePath,
  onSelect,
  onClose,
}: {
  openPaths: string[];
  activePath: string;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
}) {
  return (
    <div className="flex items-center gap-0.5 overflow-x-auto border-b border-border bg-muted/40 px-1.5 py-1.5">
      {openPaths.map((path) => {
        const fileName = path.split("/").pop();
        const isActive = path === activePath;
        return (
          <div
            key={path}
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelect(path)}
            className={cn(
              "group flex shrink-0 cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors",
              isActive
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:bg-background/60",
            )}
          >
            <span className="truncate">{fileName}</span>
            <button
              type="button"
              aria-label={`Закрыть ${fileName}`}
              onClick={(e) => {
                e.stopPropagation();
                onClose(path);
              }}
              className="rounded-sm p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
