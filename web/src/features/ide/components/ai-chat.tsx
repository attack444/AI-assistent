import { useCallback, useEffect, useRef, useState } from 'react'
import { Bot, CornerDownLeft, Send, Sparkles, User } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useAutosizeTextarea } from '@/hooks/use-autosize-textarea'
import { formatTime } from '@/lib/format'
import { cn, sleep } from '@/lib/utils'

type ChatRole = 'user' | 'assistant'

type ChatMessage = {
  id: string
  role: ChatRole
  content: string
  createdAt: string
}

const initialMessages: ChatMessage[] = [
  {
    id: 'm1',
    role: 'assistant',
    content:
      'Привет! Я агент Neobrain. Вижу проект neobrain.site и могу править файлы, ставить зависимости и поднимать превью в Docker. С чего начнём?',
    createdAt: new Date(Date.now() - 6 * 60_000).toISOString(),
  },
  {
    id: 'm2',
    role: 'user',
    content: 'Сделай заголовок на лендинге крупнее и добавь подпись про бесплатный тариф.',
    createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
  },
  {
    id: 'm3',
    role: 'assistant',
    content:
      'Готово: в Hero.tsx заголовок переведён на text-5xl, ниже добавлена строка про бесплатный старт. Изменения не сохранены — нажмите «Сохранить», чтобы записать файл.',
    createdAt: new Date(Date.now() - 5 * 60_000 + 12_000).toISOString(),
  },
]

function replyFor(prompt: string, activePath: string | undefined) {
  const file = activePath ?? 'src/pages/index.tsx'
  const normalized = prompt.toLowerCase()

  if (normalized.includes('тест')) {
    return `Добавил проверку рендера для ${file}. Запустил npm run test — 4 теста прошли, падений нет.`
  }
  if (normalized.includes('деплой') || normalized.includes('разверн')) {
    return 'Собрал образ и поднял контейнер. Нажмите «Развернуть сайт для проверки» в верхней панели — ссылка на превью придёт уведомлением.'
  }
  if (normalized.includes('ошибк') || normalized.includes('баг')) {
    return `Посмотрел ${file}: падало из-за необработанного пустого ответа шлюза. Добавил fallback и лог в llm-gateway, теперь запрос возвращает понятную ошибку вместо 500.`
  }
  return `Принял задачу «${prompt.trim()}». Открыл ${file}, подготовил правку и оставил комментарий с объяснением. Проверьте диф и сохраните файл, если всё устраивает.`
}

function MessageBubble({ message }: { message: ChatMessage }) {
  const isUser = message.role === 'user'

  return (
    <div className={cn('flex gap-2', isUser ? 'flex-row-reverse' : 'flex-row')}>
      <span
        className={cn(
          'grid size-7 shrink-0 place-items-center rounded-full',
          isUser
            ? 'bg-secondary text-secondary-foreground'
            : 'from-brand-from to-brand-to bg-linear-to-br text-white',
        )}
        aria-hidden
      >
        {isUser ? <User className="size-3.5" /> : <Bot className="size-3.5" />}
      </span>

      <div className={cn('flex min-w-0 max-w-[85%] flex-col gap-1', isUser && 'items-end')}>
        <div
          className={cn(
            'rounded-lg px-3 py-2 text-sm break-words whitespace-pre-wrap',
            isUser
              ? 'bg-primary text-primary-foreground rounded-br-sm'
              : 'bg-muted text-foreground rounded-bl-sm',
          )}
        >
          {message.content}
        </div>
        <span className="text-muted-foreground px-1 text-[11px]">
          {isUser ? 'Вы' : 'Агент'} · {formatTime(message.createdAt)}
        </span>
      </div>
    </div>
  )
}

export function AiChat({ activePath }: { activePath: string | undefined }) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages)
  const [draft, setDraft] = useState('')
  const [thinking, setThinking] = useState(false)
  const [streaming, setStreaming] = useState('')

  const textareaRef = useAutosizeTextarea(draft)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inFlight = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // Keep the transcript pinned to the newest message, including while the
  // answer is still streaming in.
  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
  }, [messages, streaming, thinking])

  const send = useCallback(async () => {
    const prompt = draft.trim()
    // Guard: ignore repeat submits while the agent is still answering.
    if (!prompt || inFlight.current) return

    inFlight.current = true
    setThinking(true)
    setDraft('')
    setMessages((current) => [
      ...current,
      {
        id: `u-${Date.now()}`,
        role: 'user',
        content: prompt,
        createdAt: new Date().toISOString(),
      },
    ])

    try {
      await sleep(700)
      if (!mounted.current) return

      const answer = replyFor(prompt, activePath)
      setThinking(false)

      // Token-by-token rendering, like a real streaming completion.
      const chunks = answer.match(/\S+\s*/g) ?? [answer]
      let buffer = ''
      for (const chunk of chunks) {
        buffer += chunk
        if (!mounted.current) return
        setStreaming(buffer)
        await sleep(24)
      }

      setStreaming('')
      setMessages((current) => [
        ...current,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: answer,
          createdAt: new Date().toISOString(),
        },
      ])
    } finally {
      inFlight.current = false
      if (mounted.current) setThinking(false)
    }
  }, [draft, activePath])

  const busy = thinking || streaming.length > 0
  const canSend = draft.trim().length > 0 && !busy

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3">
        <span className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          ИИ-агент
        </span>
        <Badge variant="default" className="gap-1">
          <Sparkles />
          llama3.1:8b
        </Badge>
      </div>

      <div
        ref={scrollRef}
        data-testid="chat-scroll"
        className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3"
      >
        {messages.map((message) => (
          <MessageBubble key={message.id} message={message} />
        ))}

        {thinking ? (
          <div className="flex gap-2">
            <span className="from-brand-from to-brand-to grid size-7 shrink-0 place-items-center rounded-full bg-linear-to-br text-white">
              <Bot className="size-3.5" />
            </span>
            <div className="bg-muted flex max-w-[85%] flex-col gap-2 rounded-lg rounded-bl-sm px-3 py-2.5">
              <Skeleton className="bg-foreground/12 h-3 w-40" />
              <Skeleton className="bg-foreground/12 h-3 w-28" />
            </div>
          </div>
        ) : null}

        {streaming ? (
          <MessageBubble
            message={{
              id: 'streaming',
              role: 'assistant',
              content: streaming,
              createdAt: new Date().toISOString(),
            }}
          />
        ) : null}
      </div>

      <form
        className="shrink-0 border-t p-3"
        onSubmit={(event) => {
          event.preventDefault()
          void send()
        }}
      >
        <div className="focus-within:border-ring focus-within:ring-ring/35 bg-background rounded-lg border shadow-xs transition-[box-shadow,border-color] focus-within:ring-[3px]">
          <Textarea
            ref={textareaRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void send()
              }
            }}
            rows={1}
            placeholder="Опишите задачу для агента…"
            aria-label="Сообщение агенту"
            data-testid="chat-input"
            className="min-h-0 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
          />
          <div className="flex items-center justify-between gap-2 px-2 pb-2">
            <span className="text-muted-foreground hidden items-center gap-1 text-[11px] sm:flex">
              <CornerDownLeft className="size-3" />
              Enter — отправить, Shift+Enter — перенос строки
            </span>
            <Button
              type="submit"
              size="sm"
              disabled={!canSend}
              loading={busy}
              data-testid="chat-send"
              className="ml-auto"
            >
              {busy ? null : <Send />}
              {busy ? 'Агент думает' : 'Отправить'}
            </Button>
          </div>
        </div>
      </form>
    </div>
  )
}
