"use client";

import * as React from "react";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { FileNode } from "@/lib/mock-data";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";

function fileIcon(name: string) {
  if (name.endsWith(".json")) return FileJson;
  if (name.endsWith(".md")) return FileText;
  return FileCode2;
}

function TreeItem({
  node,
  depth,
  activeId,
  onSelect,
}: {
  node: FileNode;
  depth: number;
  activeId: string | null;
  onSelect: (node: FileNode) => void;
}) {
  const [open, setOpen] = React.useState(depth < 2);
  const isFolder = node.type === "folder";
  const active = node.id === activeId;
  const Icon = isFolder
    ? open
      ? FolderOpen
      : Folder
    : fileIcon(node.name);

  return (
    <div>
      <button
        type="button"
        className={cn(
          "flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
          active
            ? "bg-sidebar-accent text-sidebar-accent-foreground"
            : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground"
        )}
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={() => {
          if (isFolder) setOpen((v) => !v);
          else onSelect(node);
        }}
      >
        {isFolder ? (
          open ? (
            <ChevronDown className="size-3.5 shrink-0 opacity-60" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 opacity-60" />
          )
        ) : (
          <span className="w-3.5 shrink-0" />
        )}
        <Icon className="size-3.5 shrink-0" />
        <span className="truncate">{node.name}</span>
      </button>
      {isFolder && open && node.children
        ? node.children.map((child) => (
            <TreeItem
              key={child.id}
              node={child}
              depth={depth + 1}
              activeId={activeId}
              onSelect={onSelect}
            />
          ))
        : null}
    </div>
  );
}

export function FileTreeSkeleton() {
  return (
    <div className="space-y-2 p-3">
      {Array.from({ length: 8 }).map((_, i) => (
        <Skeleton
          key={i}
          className="h-6"
          style={{ width: `${60 + (i % 3) * 12}%`, marginLeft: (i % 4) * 8 }}
        />
      ))}
    </div>
  );
}

export function FileTree({
  tree,
  activeId,
  onSelect,
  loading,
}: {
  tree: FileNode[];
  activeId: string | null;
  onSelect: (node: FileNode) => void;
  loading?: boolean;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col border-r border-border bg-sidebar">
      <div className="flex h-10 items-center border-b border-border px-3">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Файлы
        </span>
      </div>
      <ScrollArea className="flex-1">
        {loading ? (
          <FileTreeSkeleton />
        ) : (
          <div className="p-2">
            {tree.map((node) => (
              <TreeItem
                key={node.id}
                node={node}
                depth={0}
                activeId={activeId}
                onSelect={onSelect}
              />
            ))}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}
