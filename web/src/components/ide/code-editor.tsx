"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type UIEvent,
} from "react";

import { highlight } from "@/lib/highlight";
import { cn } from "@/lib/utils";

/**
 * Both layers must agree on every metric that affects glyph position, or the
 * caret drifts away from the painted text.
 */
const TEXT_METRICS =
  "font-mono text-[13px] leading-5 tracking-normal whitespace-pre";
const BOX_METRICS = "px-4 py-3";

interface CodeEditorProps {
  value: string;
  language: string;
  onChange: (value: string) => void;
  className?: string;
}

/**
 * Monaco-style editor built from a transparent textarea layered over
 * Prism-highlighted markup, with a gutter that mirrors vertical scroll.
 */
export function CodeEditor({
  value,
  language,
  onChange,
  className,
}: CodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const [caret, setCaret] = useState({ line: 1, column: 1 });

  const html = useMemo(() => highlight(value, language), [value, language]);
  const lineCount = useMemo(() => value.split("\n").length, [value]);

  const syncScroll = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    if (highlightRef.current) {
      highlightRef.current.scrollTop = textarea.scrollTop;
      highlightRef.current.scrollLeft = textarea.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = textarea.scrollTop;
    }
  }, []);

  // Opening another tab resets the textarea scroll; mirror that immediately.
  useEffect(() => {
    syncScroll();
  }, [value, syncScroll]);

  const updateCaret = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const upToCaret = textarea.value.slice(0, textarea.selectionStart);
    const lines = upToCaret.split("\n");
    setCaret({
      line: lines.length,
      column: (lines[lines.length - 1]?.length ?? 0) + 1,
    });
  }, []);

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
    onChange(event.target.value);
    updateCaret();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Tab") return;

    event.preventDefault();
    const textarea = event.currentTarget;
    const { selectionStart, selectionEnd } = textarea;
    const next =
      value.slice(0, selectionStart) + "  " + value.slice(selectionEnd);

    onChange(next);
    requestAnimationFrame(() => {
      textarea.selectionStart = textarea.selectionEnd = selectionStart + 2;
      updateCaret();
    });
  }

  function handleScroll(event: UIEvent<HTMLTextAreaElement>) {
    void event;
    syncScroll();
  }

  return (
    <div
      className={cn(
        "relative flex min-h-0 flex-1 flex-col overflow-hidden bg-card",
        className
      )}
    >
      <div className="relative flex min-h-0 flex-1">
        <div
          ref={gutterRef}
          aria-hidden
          className={cn(
            "no-scrollbar shrink-0 overflow-hidden border-r bg-muted/30 py-3 text-right select-none",
            "font-mono text-[13px] leading-5 text-muted-foreground/60"
          )}
        >
          {Array.from({ length: lineCount }, (_, index) => (
            <div key={index} className="px-2.5 tabular-nums">
              {index + 1}
            </div>
          ))}
          {/* Keeps the last line scrollable clear of the status bar. */}
          <div className="h-3" />
        </div>

        <div className="relative min-w-0 flex-1">
          <pre
            ref={highlightRef}
            aria-hidden
            style={{ tabSize: 2 }}
            className={cn(
              "code-surface pointer-events-none absolute inset-0 m-0 overflow-hidden",
              TEXT_METRICS,
              BOX_METRICS
            )}
          >
            <code
              className={`language-${language}`}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </pre>

          <textarea
            ref={textareaRef}
            value={value}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onScroll={handleScroll}
            onClick={updateCaret}
            onKeyUp={updateCaret}
            onSelect={updateCaret}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            wrap="off"
            aria-label="Редактор кода"
            style={{ tabSize: 2 }}
            className={cn(
              "absolute inset-0 h-full w-full resize-none overflow-auto border-0 bg-transparent",
              "text-transparent caret-primary outline-none selection:bg-primary/30",
              TEXT_METRICS,
              BOX_METRICS
            )}
          />
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 border-t bg-muted/30 px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
        <span className="uppercase">{language}</span>
        <span className="tabular-nums">
          Стр {caret.line}, кол {caret.column} · {lineCount} строк
        </span>
      </div>
    </div>
  );
}
