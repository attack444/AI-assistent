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
import type { IdeFileNode } from "@/lib/mock-data";
import { Skeleton } from "@/components/ui/skeleton";

function fileIcon(name: string) {
  if (name.endsWith(".json")) return FileJson;
  if (name.endsWith(".md") || name.endsWith(".txt")) return FileText;
  return FileCode2;
}

function TreeNode({
  node,
  depth,
  activeId,
  onSelect,
  expanded,
  toggle,
}: {
  node: IdeFileNode;
  depth: number;
  activeId: string | null;
  onSelect: (node: IdeFileNode) => void;
  expanded: Set<string>;
  toggle: (id: string) => void;
}) {
  const isFolder = node.type === "folder";
  const isOpen = expanded.has(node.id);
  const isActive = activeId === node.id;
  const Icon = isFolder
    ? isOpen
      ? FolderOpen
      : Folder
    : fileIcon(node.name);

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          if (isFolder) toggle(node.id);
          else onSelect(node);
        }}
        className={cn(
          "flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
          isActive
            ? "bg-primary/15 text-foreground"
            : "text-muted-foreground hover:bg-muted hover:text-foreground"
        )}
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
      >
        {isFolder ? (
          isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
          )
        ) : (
          <span className="w-3.5 shrink-0" />
        )}
        <Icon className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{node.name}</span>
      </button>

      {isFolder && isOpen && node.children
        ? node.children.map((child) => (
            <TreeNode
              key={child.id}
              node={child}
              depth={depth + 1}
              activeId={activeId}
              onSelect={onSelect}
              expanded={expanded}
              toggle={toggle}
            />
          ))
        : null}
    </div>
  );
}

export function FileTreeSkeleton() {
  return (
    <div className="space-y-2 p-3">
      {[40, 70, 55, 80, 45, 65].map((w, i) => (
        <Skeleton
          key={i}
          className="h-5"
          style={{ width: `${w}%`, marginLeft: i % 3 === 0 ? 0 : 12 }}
        />
      ))}
    </div>
  );
}

export function FileTree({
  tree,
  activeId,
  onSelect,
}: {
  tree: IdeFileNode[];
  activeId: string | null;
  onSelect: (node: IdeFileNode) => void;
}) {
  const [expanded, setExpanded] = React.useState<Set<string>>(
    () => new Set(["src", "src/app", "src/lib"])
  );

  const toggle = React.useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  return (
    <div className="h-full overflow-y-auto p-2">
      <p className="mb-2 px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
        Файлы
      </p>
      {tree.map((node) => (
        <TreeNode
          key={node.id}
          node={node}
          depth={0}
          activeId={activeId}
          onSelect={onSelect}
          expanded={expanded}
          toggle={toggle}
        />
      ))}
    </div>
  );
}
