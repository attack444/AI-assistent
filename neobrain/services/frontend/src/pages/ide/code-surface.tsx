import { useRef } from "react";

/**
 * Лёгкий редактор кода: прозрачная textarea поверх подсвеченного <pre>,
 * идеально совмещённых по шрифту/отступам — классический приём вместо
 * подключения тяжёлого Monaco. Поддерживает Tab для отступа.
 */
export function CodeSurface({
  value,
  onValueChange,
  highlightedHtml,
  className,
}: {
  value: string;
  onValueChange: (value: string) => void;
  highlightedHtml: string;
  className?: string;
}) {
  const preRef = useRef<HTMLPreElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  function syncScroll() {
    if (preRef.current && textareaRef.current) {
      preRef.current.scrollTop = textareaRef.current.scrollTop;
      preRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Tab") return;
    event.preventDefault();
    const el = event.currentTarget;
    const { selectionStart, selectionEnd } = el;
    const next = `${value.slice(0, selectionStart)}  ${value.slice(selectionEnd)}`;
    onValueChange(next);
    requestAnimationFrame(() => {
      el.selectionStart = el.selectionEnd = selectionStart + 2;
    });
  }

  return (
    <div className={`code-surface relative ${className ?? ""}`}>
      <pre
        ref={preRef}
        aria-hidden
        className="code-editor-syntax code-surface-text pointer-events-none absolute inset-0 m-0 overflow-auto"
        dangerouslySetInnerHTML={{ __html: `${highlightedHtml}<br />` }}
      />
      <textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        onScroll={syncScroll}
        onKeyDown={handleKeyDown}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-label="Редактор кода"
        className="code-surface-text absolute inset-0 resize-none overflow-auto bg-transparent text-transparent caret-foreground outline-none"
      />
    </div>
  );
}
