"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { BotIcon, SendIcon, SparklesIcon } from "lucide-react";

import { ActionButton } from "@/components/action-button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAsyncAction } from "@/hooks/use-async-action";
import type { ChatMessage } from "@/lib/types";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [
  "Добавь тесты на форму заявки",
  "Проверь SEO и мета-теги",
  "Как задеплоить контейнер?",
];

const GREETING: ChatMessage = {
  id: "seed",
  role: "assistant",
  content:
    "Привет! Я агент NeoBrain. Открыл проект «Сундук Студия» — могу читать файлы, " +
    "предлагать правки диффом и разворачивать превью в Docker.\n\nЧто делаем?",
  createdAt: new Date(0).toISOString(),
};

interface AiChatProps {
  activePath: string | null;
  isLoading?: boolean;
}

export function AiChat({ activePath, isLoading }: AiChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([GREETING]);
  const [draft, setDraft] = useState("");

  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const { run, isPending } = useAsyncAction(
    async (prompt: string) => {
      const response = await fetch("/api/ide/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, file: activePath }),
      });

      const payload = (await response.json()) as {
        reply?: string;
        message?: string;
      };

      if (!response.ok || !payload.reply) {
        throw new Error(payload.message ?? "Агент не ответил");
      }

      setMessages((current) => [
        ...current,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: payload.reply as string,
          createdAt: new Date().toISOString(),
        },
      ]);

      return payload.reply;
    },
    {
      error: (cause) =>
        `Ошибка ИИ: ${cause instanceof Error ? cause.message : "запрос не прошёл"}`,
    }
  );

  // Pin to the newest message, including while the typing indicator appears.
  useLayoutEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, isPending]);

  // The composer grows with its content up to a ceiling, then scrolls.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 160)}px`;
  }, [draft]);

  function submit(prompt: string) {
    const trimmed = prompt.trim();
    if (!trimmed || isPending) return;

    setMessages((current) => [
      ...current,
      {
        id: `u_${Date.now()}`,
        role: "user",
        content: trimmed,
        createdAt: new Date().toISOString(),
      },
    ]);
    setDraft("");
    void run(trimmed);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    submit(draft);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit(draft);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar">
      <header className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
        <SparklesIcon className="size-3.5 text-primary" />
        <span className="text-xs font-medium">ИИ-агент</span>
        <span className="ml-auto truncate font-mono text-[11px] text-muted-foreground">
          {activePath ?? "файл не выбран"}
        </span>
      </header>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3"
        aria-live="polite"
        aria-label="История переписки с ИИ"
      >
        {isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-16 w-4/5 rounded-lg" />
            <Skeleton className="ml-auto h-10 w-3/5 rounded-lg" />
            <Skeleton className="h-24 w-11/12 rounded-lg" />
          </div>
        ) : (
          <>
            {messages.map((message) => (
              <Bubble key={message.id} message={message} />
            ))}
            {isPending && <TypingBubble />}
          </>
        )}
      </div>

      {messages.length <= 1 && !isLoading && (
        <div className="flex shrink-0 flex-wrap gap-1.5 px-3 pb-2">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={isPending}
              onClick={() => submit(suggestion)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] text-muted-foreground transition-colors",
                "hover:border-primary/40 hover:bg-primary/10 hover:text-foreground",
                "disabled:pointer-events-none disabled:opacity-50"
              )}
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={handleSubmit} className="shrink-0 border-t p-2.5">
        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            rows={1}
            placeholder="Опишите задачу для агента…"
            aria-label="Сообщение агенту"
            className={cn(
              "min-h-8 flex-1 resize-none rounded-lg border border-input bg-background px-2.5 py-1.5",
              "text-sm leading-5 outline-none transition-colors placeholder:text-muted-foreground",
              "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
              "disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
            )}
          />
          <ActionButton
            type="submit"
            size="icon"
            isPending={isPending}
            disabled={!draft.trim()}
            aria-label="Отправить"
          >
            <SendIcon />
          </ActionButton>
        </div>
        <p className="mt-1.5 px-0.5 text-[11px] text-muted-foreground">
          Enter — отправить, Shift + Enter — новая строка
        </p>
      </form>
    </div>
  );
}

function Bubble({ message }: { message: ChatMessage }) {
  const isUser = message.role === "user";

  return (
    <div className={cn("flex gap-2", isUser && "flex-row-reverse")}>
      {!isUser && (
        <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-brand-gradient text-white">
          <BotIcon className="size-3.5" />
        </span>
      )}
      <div
        className={cn(
          "max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap",
          isUser
            ? "bg-primary text-primary-foreground"
            : "border bg-card text-card-foreground"
        )}
      >
        {message.content}
      </div>
    </div>
  );
}

function TypingBubble() {
  return (
    <div className="flex gap-2">
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-brand-gradient text-white">
        <BotIcon className="size-3.5" />
      </span>
      <div className="flex items-center gap-1 rounded-lg border bg-card px-3 py-2.5">
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </div>
    </div>
  );
}
