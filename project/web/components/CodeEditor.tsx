"use client";

import { useCallback } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";

function langFromPath(path: string): string {
  const ext = (path.split(".").pop() || "").toLowerCase();
  const map: Record<string, string> = {
    js: "javascript",
    jsx: "javascript",
    ts: "typescript",
    tsx: "typescript",
    py: "python",
    php: "php",
    css: "css",
    scss: "scss",
    html: "html",
    htm: "html",
    json: "json",
    md: "markdown",
    sh: "shell",
    yml: "yaml",
    yaml: "yaml",
    sql: "sql",
    env: "ini",
    txt: "plaintext",
  };
  return map[ext] || "plaintext";
}

type Props = {
  path: string;
  value: string;
  onChange: (v: string) => void;
  onSave?: () => void;
};

/** Monaco-based code editor: syntax highlighting, Ctrl/Cmd+S to save. */
export function CodeEditor({ path, value, onChange, onSave }: Props) {
  const lang = langFromPath(path);

  const handleMount: OnMount = useCallback(
    (editor, monaco) => {
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
        onSave?.();
      });
    },
    [onSave],
  );

  return (
    <div className="code-editor">
      <div className="code-editor-meta mono muted">
        {lang}
        {" · "}
        Ctrl+S сохранить
      </div>
      <div className="code-editor-area">
        <Editor
          // key заставляет Monaco пересоздать модель при смене файла —
          // иначе история undo/язык подсветки "тянутся" из прошлого файла.
          key={path}
          height="100%"
          language={lang}
          value={value}
          theme="vs-dark"
          onChange={(v) => onChange(v ?? "")}
          onMount={handleMount}
          options={{
            fontSize: 13,
            minimap: { enabled: false },
            wordWrap: "on",
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 2,
          }}
        />
      </div>
    </div>
  );
}

export function previewUrlForPath(path: string): string | null {
  const m = path.match(/\/(?:opt\/sites|var\/ai-helper\/sites)\/([^/]+)\/(.*)$/);
  if (!m) return null;
  const [, site, rest] = m;
  if (!rest || rest.endsWith("/")) return `/sites/${site}/`;
  return `/sites/${site}/${rest}`;
}
