"use client";

import * as React from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { useAsyncAction } from "@/hooks/use-async-action";
import { cn } from "@/lib/utils";
import { runAgent, ApiError } from "@/lib/api";
import type { ChatMessage } from "@/lib/mock-data";

export function ChatSkeleton() {
  return (
    <div className="flex flex-col gap-3 p-4">
      <Skeleton className="h-14 w-3/4 self-start rounded-lg" />
      <Skeleton className="h-10 w-2/3 self-end rounded-lg" />
      <Skeleton className="h-16 w-4/5 self-start rounded-lg" />
    </div>
  );
}

function extractReply(data: {
  content?: string;
  text?: string;
  output?: string;
  message?: string;
  choices?: { message?: { content?: string } }[];
}): string {
  return (
    data.content ||
    data.text ||
    data.output ||
    data.message ||
    data.choices?.[0]?.message?.content ||
    "Готово. Проверьте diff / ответ модели в логах."
  );
}

export function AiChat({
  initialMessages,
  loading,
}: {
  initialMessages: ChatMessage[];
  loading?: boolean;
}) {
  const [messages, setMessages] = React.useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = React.useState("");
  const bottomRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setMessages(initialMessages);
  }, [initialMessages]);

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const sendAction = React.useCallback(async () => {
    const text = input.trim();
    if (!text) {
      toast.error("Введите сообщение");
      return;
    }

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");

    let reply: string;
    try {
      const data = await runAgent(text);
      reply = extractReply(data);
      toast.success("Ответ ИИ получен");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        reply =
          "Нужен вход в NeoBrain, чтобы вызывать агента. Пока локальный ответ: опишите правку в файле — я подскажу diff-подход.";
        toast.error("Нужен вход для /api/agent/run");
      } else if (err instanceof ApiError && err.status === 402) {
        reply = "Недостаточно баланса для запуска агента. Пополните счёт в кабинете.";
        toast.error("Недостаточно средств");
      } else {
        // Fallback без бэкенда
        await new Promise((r) => setTimeout(r, 600));
        reply =
          "API агента недоступен. Локально: правьте активный файл через diff и проверьте превью контейнера.";
        toast.message("Офлайн-ответ (API недоступен)");
      }
    }

    const aiMsg: ChatMessage = {
      id: `a-${Date.now()}`,
      role: "assistant",
      content: reply,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, aiMsg]);
  }, [input]);

  const { run: send, pending } = useAsyncAction(sendAction);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!pending) void send();
    }
  };

  if (loading) {
    return (
      <div className="flex h-full flex-col">
        <div className="border-b border-border px-4 py-3">
          <Skeleton className="h-4 w-28" />
        </div>
        <ChatSkeleton />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold">ИИ-агент</h2>
        <p className="text-xs text-muted-foreground">NeoBrain Studio</p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="flex flex-col gap-3">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={cn(
                "max-w-[92%] rounded-lg px-3 py-2 text-sm leading-relaxed",
                msg.role === "user"
                  ? "ml-auto bg-chat-user text-chat-user-foreground"
                  : "mr-auto bg-chat-ai text-chat-ai-foreground"
              )}
            >
              {msg.content}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      </div>

      <div className="shrink-0 border-t border-border p-3">
        <div className="flex items-end gap-2">
          <Textarea
            autoGrow
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Опишите задачу для агента…"
            disabled={pending}
            rows={1}
            className="min-h-[40px] flex-1"
          />
          <Button
            size="icon"
            loading={pending}
            disabled={pending || !input.trim()}
            onClick={() => void send()}
            aria-label="Отправить"
          >
            {!pending ? <Send className="h-4 w-4" /> : null}
          </Button>
        </div>
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          Enter — отправить · Shift+Enter — новая строка
        </p>
      </div>
    </div>
  );
}
