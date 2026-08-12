import { useState } from "react";
import {
  ChevronRight,
  File,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  Palette,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import type { FileNode, TreeNode } from "@/data/mock-ide";

const iconByLanguage: Record<FileNode["language"], LucideIcon> = {
  tsx: File,
  ts: File,
  css: Palette,
  json: FileJson,
  md: FileText,
};

const colorByLanguage: Record<FileNode["language"], string> = {
  tsx: "text-chart-2",
  ts: "text-warning",
  css: "text-chart-1",
  json: "text-muted-foreground",
  md: "text-muted-foreground",
};

function FileRow({
  node,
  depth,
  activePath,
  onOpenFile,
}: {
  node: FileNode;
  depth: number;
  activePath: string;
  onOpenFile: (file: FileNode) => void;
}) {
  const Icon = iconByLanguage[node.language];
  const isActive = node.path === activePath;

  return (
    <button
      type="button"
      onClick={() => onOpenFile(node)}
      style={{ paddingLeft: `${depth * 14 + 10}px` }}
      className={cn(
        "flex w-full items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-sm transition-colors",
        isActive
          ? "bg-primary/10 font-medium text-primary"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <Icon className={cn("size-3.5 shrink-0", colorByLanguage[node.language])} />
      <span className="truncate">{node.name}</span>
    </button>
  );
}

function FolderRow({
  node,
  depth,
  activePath,
  onOpenFile,
}: {
  node: Extract<TreeNode, { type: "folder" }>;
  depth: number;
  activePath: string;
  onOpenFile: (file: FileNode) => void;
}) {
  const [open, setOpen] = useState(true);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{ paddingLeft: `${depth * 14 + 10}px` }}
        className="flex w-full items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-sm text-foreground hover:bg-muted"
      >
        <ChevronRight
          className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-90")}
        />
        {open ? (
          <FolderOpen className="size-3.5 shrink-0 text-primary" />
        ) : (
          <Folder className="size-3.5 shrink-0 text-primary" />
        )}
        <span className="truncate font-medium">{node.name}</span>
      </button>
      {open && (
        <div>
          {node.children.map((child) => (
            <TreeRow
              key={child.path}
              node={child}
              depth={depth + 1}
              activePath={activePath}
              onOpenFile={onOpenFile}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function TreeRow({
  node,
  depth,
  activePath,
  onOpenFile,
}: {
  node: TreeNode;
  depth: number;
  activePath: string;
  onOpenFile: (file: FileNode) => void;
}) {
  if (node.type === "folder") {
    return (
      <FolderRow node={node} depth={depth} activePath={activePath} onOpenFile={onOpenFile} />
    );
  }
  return (
    <FileRow node={node} depth={depth} activePath={activePath} onOpenFile={onOpenFile} />
  );
}

export function FileTree({
  nodes,
  activePath,
  onOpenFile,
}: {
  nodes: TreeNode[];
  activePath: string;
  onOpenFile: (file: FileNode) => void;
}) {
  return (
    <div className="flex flex-col gap-0.5 py-2">
      {nodes.map((node) => (
        <TreeRow key={node.path} node={node} depth={0} activePath={activePath} onOpenFile={onOpenFile} />
      ))}
    </div>
  );
}
