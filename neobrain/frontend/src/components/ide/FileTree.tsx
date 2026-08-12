import {
  ChevronDown,
  ChevronRight,
  File,
  FileCode,
  FileJson,
  Folder,
  FolderOpen,
} from "lucide-react"
import { useState } from "react"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"

export interface FileNode {
  name: string
  path: string
  type: "file" | "folder"
  children?: FileNode[]
}

interface FileTreeProps {
  tree: FileNode[]
  activeFile: string
  onSelect: (path: string) => void
}

function fileIcon(name: string) {
  if (name.endsWith(".json")) return FileJson
  if (name.endsWith(".ts") || name.endsWith(".tsx") || name.endsWith(".js"))
    return FileCode
  return File
}

function TreeNode({
  node,
  depth,
  activeFile,
  onSelect,
}: {
  node: FileNode
  depth: number
  activeFile: string
  onSelect: (path: string) => void
}) {
  const [open, setOpen] = useState(depth < 2)

  if (node.type === "folder") {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-1 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
        >
          {open ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronRight className="size-3.5 shrink-0" />}
          {open ? <FolderOpen className="size-4 shrink-0 text-primary" /> : <Folder className="size-4 shrink-0" />}
          <span className="truncate">{node.name}</span>
        </button>
        {open &&
          node.children?.map((child) => (
            <TreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              activeFile={activeFile}
              onSelect={onSelect}
            />
          ))}
      </div>
    )
  }

  const Icon = fileIcon(node.name)
  const active = activeFile === node.path

  return (
    <button
      type="button"
      onClick={() => onSelect(node.path)}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
        active
          ? "bg-primary/15 text-foreground font-medium"
          : "text-muted-foreground hover:bg-accent hover:text-foreground"
      )}
      style={{ paddingLeft: `${depth * 12 + 20}px` }}
    >
      <Icon className="size-4 shrink-0" />
      <span className="truncate">{node.name}</span>
    </button>
  )
}

export function FileTree({ tree, activeFile, onSelect }: FileTreeProps) {
  return (
    <ScrollArea className="h-full">
      <div className="p-2">
        {tree.map((node) => (
          <TreeNode
            key={node.path}
            node={node}
            depth={0}
            activeFile={activeFile}
            onSelect={onSelect}
          />
        ))}
      </div>
    </ScrollArea>
  )
}

export const DEMO_FILE_TREE: FileNode[] = [
  {
    name: "src",
    path: "src",
    type: "folder",
    children: [
      {
        name: "components",
        path: "src/components",
        type: "folder",
        children: [
          { name: "App.tsx", path: "src/components/App.tsx", type: "file" },
          { name: "Header.tsx", path: "src/components/Header.tsx", type: "file" },
        ],
      },
      { name: "main.tsx", path: "src/main.tsx", type: "file" },
      { name: "index.css", path: "src/index.css", type: "file" },
    ],
  },
  {
    name: "package.json",
    path: "package.json",
    type: "file",
  },
]
