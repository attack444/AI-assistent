import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  File,
  FileCode2,
  FileJson2,
  FileText,
  Folder,
  FolderOpen,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { FileNode } from "@/lib/ide-mock-data";

function FileIcon({ node }: { node: FileNode }) {
  if (node.type === "folder") return null;
  switch (node.language) {
    case "tsx":
    case "ts":
      return <FileCode2 className="size-4 text-brand-neobrain" />;
    case "json":
      return <FileJson2 className="size-4 text-warning" />;
    case "md":
      return <FileText className="size-4 text-muted-foreground" />;
    default:
      return <File className="size-4 text-muted-foreground" />;
  }
}

function TreeNode({
  node,
  depth,
  activePath,
  onSelectFile,
}: {
  node: FileNode;
  depth: number;
  activePath: string;
  onSelectFile: (path: string) => void;
}) {
  const [open, setOpen] = useState(true);

  if (node.type === "folder") {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          style={{ paddingLeft: 8 + depth * 14 }}
        >
          {open ? (
            <ChevronDown className="size-3.5 shrink-0" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0" />
          )}
          {open ? (
            <FolderOpen className="size-4 shrink-0 text-primary" />
          ) : (
            <Folder className="size-4 shrink-0 text-primary" />
          )}
          <span className="truncate">{node.name}</span>
        </button>
        {open && node.children && (
          <div>
            {node.children.map((child) => (
              <TreeNode
                key={child.path}
                node={child}
                depth={depth + 1}
                activePath={activePath}
                onSelectFile={onSelectFile}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  const isActive = node.path === activePath;

  return (
    <button
      type="button"
      onClick={() => onSelectFile(node.path)}
      className={cn(
        "flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
        isActive
          ? "bg-primary/10 font-medium text-primary"
          : "text-foreground/80 hover:bg-accent hover:text-accent-foreground",
      )}
      style={{ paddingLeft: 8 + depth * 14 + 18 }}
    >
      <FileIcon node={node} />
      <span className="truncate">{node.name}</span>
    </button>
  );
}

export function FileTree({
  tree,
  activePath,
  onSelectFile,
}: {
  tree: FileNode[];
  activePath: string;
  onSelectFile: (path: string) => void;
}) {
  return (
    <div className="space-y-0.5 p-2">
      {tree.map((node) => (
        <TreeNode
          key={node.path}
          node={node}
          depth={0}
          activePath={activePath}
          onSelectFile={onSelectFile}
        />
      ))}
    </div>
  );
}
