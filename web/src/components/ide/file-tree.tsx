"use client";

import { useState } from "react";
import { ChevronRightIcon, FolderIcon, FolderOpenIcon } from "lucide-react";

import { FileTypeIconFor } from "@/components/ide/file-icon";
import { Skeleton } from "@/components/ui/skeleton";
import type { FileNode } from "@/lib/types";
import { cn } from "@/lib/utils";

interface FileTreeProps {
  nodes: FileNode[];
  activePath: string | null;
  dirtyPaths: Set<string>;
  onOpen: (node: FileNode) => void;
  isLoading?: boolean;
}

export function FileTree({
  nodes,
  activePath,
  dirtyPaths,
  onOpen,
  isLoading,
}: FileTreeProps) {
  if (isLoading) {
    return (
      <div className="space-y-1.5 p-2">
        {[10, 8, 7, 9, 6, 8, 7, 5].map((width, index) => (
          <div key={index} className="flex items-center gap-2 px-2 py-1">
            <Skeleton className="size-4 shrink-0 rounded" />
            <Skeleton className="h-3.5" style={{ width: `${width * 10}px` }} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="p-1.5" role="tree" aria-label="Файлы проекта">
      {nodes.map((node) => (
        <TreeNode
          key={node.path}
          node={node}
          depth={0}
          activePath={activePath}
          dirtyPaths={dirtyPaths}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}

function TreeNode({
  node,
  depth,
  activePath,
  dirtyPaths,
  onOpen,
}: {
  node: FileNode;
  depth: number;
  activePath: string | null;
  dirtyPaths: Set<string>;
  onOpen: (node: FileNode) => void;
}) {
  const [expanded, setExpanded] = useState(depth < 1);

  const indent = { paddingLeft: `${depth * 12 + 8}px` };

  if (node.type === "dir") {
    return (
      <div>
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          style={indent}
          aria-expanded={expanded}
          className={cn(
            "flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-sm",
            "text-foreground/85 transition-colors hover:bg-accent",
            "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          )}
        >
          <ChevronRightIcon
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform",
              expanded && "rotate-90"
            )}
          />
          {expanded ? (
            <FolderOpenIcon className="size-4 shrink-0 text-primary" />
          ) : (
            <FolderIcon className="size-4 shrink-0 text-primary" />
          )}
          <span className="truncate">{node.name}</span>
        </button>

        {expanded && node.children && (
          <div role="group">
            {node.children.map((child) => (
              <TreeNode
                key={child.path}
                node={child}
                depth={depth + 1}
                activePath={activePath}
                dirtyPaths={dirtyPaths}
                onOpen={onOpen}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  const active = node.path === activePath;
  const dirty = dirtyPaths.has(node.path);

  return (
    <button
      type="button"
      onClick={() => onOpen(node)}
      style={indent}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-sm transition-colors",
        "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        active
          ? "bg-primary/12 font-medium text-foreground"
          : "text-muted-foreground hover:bg-accent hover:text-foreground"
      )}
    >
      <span className="w-3.5 shrink-0" />
      <FileTypeIconFor language={node.language} />
      <span className="truncate">{node.name}</span>
      {dirty && (
        <span
          aria-label="Не сохранено"
          className="ml-auto size-1.5 shrink-0 rounded-full bg-primary"
        />
      )}
    </button>
  );
}
