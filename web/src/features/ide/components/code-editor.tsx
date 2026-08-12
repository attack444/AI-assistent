import { useMemo } from 'react'

import { cn } from '@/lib/utils'
import { languageFromPath, tokenClassName, tokenizeLines } from '../lib/highlight'

const GUTTER = 'w-12'

/**
 * Monaco-style editor without the Monaco payload: a transparent textarea sits
 * exactly on top of a highlighted, line-numbered rendering of the same text.
 */
export function CodeEditor({
  path,
  value,
  onChange,
}: {
  path: string
  value: string
  onChange: (value: string) => void
}) {
  const language = useMemo(() => languageFromPath(path), [path])
  const lines = useMemo(() => tokenizeLines(value, language), [value, language])

  return (
    <div className="scrollbar-thin bg-background relative h-full min-h-0 overflow-auto">
      <div className="relative min-h-full w-max min-w-full">
        <pre
          aria-hidden
          className="pointer-events-none block py-3 font-mono text-[13px] leading-[22px]"
        >
          {lines.map((tokens, index) => (
            <div key={index} className="flex">
              <span
                className={cn(
                  'bg-background text-muted-foreground/60 sticky left-0 shrink-0 pr-3 text-right tabular-nums select-none',
                  GUTTER,
                )}
              >
                {index + 1}
              </span>
              <code className="block pr-8 whitespace-pre">
                {tokens.length === 0
                  ? '\u00a0'
                  : tokens.map((token, tokenIndex) => (
                      <span key={tokenIndex} className={tokenClassName[token.type]}>
                        {token.value}
                      </span>
                    ))}
              </code>
            </div>
          ))}
        </pre>

        <textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label={`Редактор файла ${path}`}
          data-testid="code-editor-input"
          className="caret-foreground absolute inset-y-0 right-0 left-12 resize-none overflow-hidden border-0 bg-transparent py-3 pr-8 font-mono text-[13px] leading-[22px] text-transparent whitespace-pre outline-none"
        />
      </div>
    </div>
  )
}
