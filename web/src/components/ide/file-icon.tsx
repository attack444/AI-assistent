import {
  FileCodeIcon,
  FileJsonIcon,
  FileTextIcon,
  FileTypeIcon,
  ContainerIcon,
  FileIcon,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

const BY_LANGUAGE: Record<string, { icon: LucideIcon; className: string }> = {
  tsx: { icon: FileCodeIcon, className: "text-sky-500" },
  ts: { icon: FileCodeIcon, className: "text-blue-500" },
  jsx: { icon: FileCodeIcon, className: "text-sky-500" },
  js: { icon: FileCodeIcon, className: "text-amber-500" },
  css: { icon: FileTypeIcon, className: "text-violet-500" },
  json: { icon: FileJsonIcon, className: "text-amber-500" },
  md: { icon: FileTextIcon, className: "text-muted-foreground" },
  docker: { icon: ContainerIcon, className: "text-cyan-500" },
};

export function FileTypeIconFor({
  language,
  className,
}: {
  language?: string;
  className?: string;
}) {
  const match = language ? BY_LANGUAGE[language] : undefined;
  const Icon = match?.icon ?? FileIcon;

  return (
    <Icon
      className={cn(
        "size-4 shrink-0",
        match?.className ?? "text-muted-foreground",
        className
      )}
    />
  );
}
