"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import { Skeleton } from "@/components/ui/skeleton";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full flex-col gap-2 bg-editor p-4">
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-2/5" />
    </div>
  ),
});

function languageFromName(name?: string) {
  if (!name) return "plaintext";
  if (name.endsWith(".tsx") || name.endsWith(".ts")) return "typescript";
  if (name.endsWith(".jsx") || name.endsWith(".js")) return "javascript";
  if (name.endsWith(".json")) return "json";
  if (name.endsWith(".css")) return "css";
  if (name.endsWith(".md")) return "markdown";
  if (name.endsWith(".html")) return "html";
  return "plaintext";
}

export function CodeEditor({
  fileName,
  value,
  onChange,
}: {
  fileName: string | null;
  value: string;
  onChange: (value: string) => void;
}) {
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => setMounted(true), []);

  if (!fileName) {
    return (
      <div className="flex h-full items-center justify-center bg-editor text-sm text-muted-foreground">
        Выберите файл для редактирования
      </div>
    );
  }

  if (!mounted) {
    return (
      <div className="flex h-full flex-col gap-2 bg-editor p-4">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    );
  }

  return (
    <div className="h-full min-h-[240px] bg-editor">
      <MonacoEditor
        height="100%"
        language={languageFromName(fileName)}
        theme={resolvedTheme === "dark" ? "vs-dark" : "light"}
        value={value}
        onChange={(v) => onChange(v ?? "")}
        options={{
          fontSize: 13,
          fontFamily: "var(--font-geist-mono), ui-monospace, monospace",
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          automaticLayout: true,
          padding: { top: 12 },
          renderLineHighlight: "line",
          tabSize: 2,
          wordWrap: "on",
        }}
      />
    </div>
  );
}
