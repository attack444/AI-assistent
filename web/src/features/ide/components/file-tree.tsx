import { useState } from 'react'
import {
  Braces,
  ChevronDown,
  ChevronRight,
  Container,
  FileCode,
  FileText,
  Folder,
  FolderOpen,
  Hash,
  type LucideIcon,
} from 'lucide-react'

import { cn } from '@/lib/utils'
import { projectTree, type TreeNode } from '../data/project-files'

function fileIcon(name: string): { Icon: LucideIcon; className: string } {
  if (name.endsWith('.tsx')) return { Icon: FileCode, className: 'text-sky-500' }
  if (name.endsWith('.ts')) return { Icon: FileCode, className: 'text-blue-500' }
  if (name.endsWith('.json')) return { Icon: Braces, className: 'text-amber-500' }
  if (name.endsWith('.css')) return { Icon: Hash, className: 'text-violet-500' }
  if (name.endsWith('.md')) return { Icon: FileText, className: 'text-muted-foreground' }
  if (name === 'Dockerfile') return { Icon: Container, className: 'text-cyan-500' }
  return { Icon: FileText, className: 'text-muted-foreground' }
}

function TreeItem({
  node,
  depth,
  activePath,
  modified,
  expanded,
  onToggle,
  onOpen,
}: {
  node: TreeNode
  depth: number
  activePath: string | undefined
  modified: Set<string>
  expanded: Set<string>
  onToggle: (path: string) => void
  onOpen: (path: string) => void
}) {
  const indent = { paddingLeft: `${depth * 12 + 8}px` }

  if (node.kind === 'folder') {
    const isOpen = expanded.has(node.path)
    return (
      <li>
        <button
          type="button"
          onClick={() => onToggle(node.path)}
          aria-expanded={isOpen}
          style={indent}
          className="hover:bg-accent text-foreground flex w-full items-center gap-1.5 rounded-md py-1.5 pr-2 text-sm transition-colors"
        >
          {isOpen ? (
            <ChevronDown className="text-muted-foreground size-3.5 shrink-0" />
          ) : (
            <ChevronRight className="text-muted-foreground size-3.5 shrink-0" />
          )}
          {isOpen ? (
            <FolderOpen className="size-4 shrink-0 text-amber-500" />
          ) : (
            <Folder className="size-4 shrink-0 text-amber-500" />
          )}
          <span className="truncate">{node.name}</span>
        </button>
        {isOpen ? (
          <ul>
            {node.children.map((child) => (
              <TreeItem
                key={child.id}
                node={child}
                depth={depth + 1}
                activePath={activePath}
                modified={modified}
                expanded={expanded}
                onToggle={onToggle}
                onOpen={onOpen}
              />
            ))}
          </ul>
        ) : null}
      </li>
    )
  }

  const { Icon, className } = fileIcon(node.name)
  const isActive = node.path === activePath

  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(node.path)}
        aria-current={isActive ? 'true' : undefined}
        style={indent}
        className={cn(
          'group flex w-full items-center gap-1.5 rounded-md py-1.5 pr-2 text-sm transition-colors',
          'text-muted-foreground hover:bg-accent hover:text-foreground',
          isActive && 'bg-accent text-foreground font-medium',
        )}
      >
        <span className="w-3.5 shrink-0" aria-hidden />
        <Icon className={cn('size-4 shrink-0', className)} />
        <span className="truncate">{node.name}</span>
        {modified.has(node.path) ? (
          <span
            className="bg-primary ml-auto size-1.5 shrink-0 rounded-full"
            title="Есть несохранённые изменения"
          />
        ) : null}
      </button>
    </li>
  )
}

export function FileTree({
  activePath,
  modified,
  onOpen,
}: {
  activePath: string | undefined
  modified: Set<string>
  onOpen: (path: string) => void
}) {
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(['src', 'src/components', 'src/pages']),
  )

  const toggle = (path: string) =>
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between border-b px-3">
        <span className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          Проводник
        </span>
        <span className="text-muted-foreground truncate font-mono text-xs">neobrain.site</span>
      </div>
      <ul className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-2">
        {projectTree.map((node) => (
          <TreeItem
            key={node.id}
            node={node}
            depth={0}
            activePath={activePath}
            modified={modified}
            expanded={expanded}
            onToggle={toggle}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </div>
  )
}
