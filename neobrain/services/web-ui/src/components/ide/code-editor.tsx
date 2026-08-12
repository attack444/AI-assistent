import { useMemo, useRef } from "react";

import { cn } from "@/lib/utils";

const KEYWORDS =
  /\b(import|export|default|from|function|return|const|let|var|async|await|if|else|type|interface|new|useState|useEffect|useRef)\b/g;

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * Очень лёгкая псевдо-подсветка синтаксиса (без загрузки Monaco):
 * раскрашивает строки, комментарии, числа и ключевые слова через
 * простые регулярки — достаточно для "стилизованного под IDE" вида.
 */
function highlight(code: string, language?: string) {
  let html = escapeHtml(code);

  html = html.replace(
    /(\/\/.*$)/gm,
    '<span class="text-muted-foreground italic">$1</span>',
  );
  html = html.replace(
    /(&quot;.*?&quot;|'.*?'|`.*?`)/g,
    '<span class="text-success">$1</span>',
  );
  html = html.replace(
    /\b(\d+(\.\d+)?)\b/g,
    '<span class="text-warning">$1</span>',
  );

  if (language !== "css" && language !== "md") {
    html = html.replace(
      KEYWORDS,
      '<span class="text-brand-neobrain font-medium">$1</span>',
    );
  }

  if (language === "css") {
    html = html.replace(
      /(--[\w-]+|[a-z-]+)(?=:)/g,
      '<span class="text-brand-neobrain">$1</span>',
    );
  }

  return html;
}

export function CodeEditor({
  value,
  onChange,
  language,
}: {
  value: string;
  onChange: (value: string) => void;
  language?: string;
}) {
  const preRef = useRef<HTMLPreElement>(null);
  const lines = useMemo(() => value.split("\n"), [value]);
  const highlighted = useMemo(() => highlight(value, language), [value, language]);

  function syncScroll(e: React.UIEvent<HTMLTextAreaElement>) {
    if (preRef.current) {
      preRef.current.scrollTop = e.currentTarget.scrollTop;
      preRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  }

  return (
    <div className="relative flex-1 overflow-hidden bg-background font-mono text-sm">
      <div className="flex h-full">
        {/* Нумерация строк */}
        <div
          aria-hidden
          className="select-none border-r border-border bg-muted/30 px-3 py-3 text-right text-muted-foreground"
        >
          {lines.map((_, i) => (
            <div key={i} className="leading-6">
              {i + 1}
            </div>
          ))}
        </div>

        <div className="relative flex-1 overflow-hidden">
          <pre
            ref={preRef}
            aria-hidden
            className="pointer-events-none absolute inset-0 overflow-auto whitespace-pre px-3 py-3 leading-6"
            dangerouslySetInnerHTML={{ __html: highlighted }}
          />
          <textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onScroll={syncScroll}
            spellCheck={false}
            className={cn(
              "absolute inset-0 h-full w-full resize-none overflow-auto whitespace-pre bg-transparent px-3 py-3 leading-6 text-transparent caret-foreground outline-none",
            )}
          />
        </div>
      </div>
    </div>
  );
}
