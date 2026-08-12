"use client";

import * as React from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { useAsyncAction } from "@/hooks/use-async-action";
import { cn } from "@/lib/utils";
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

    // Имитация ответа ИИ
    await new Promise((r) => setTimeout(r, 1100));

    const aiMsg: ChatMessage = {
      id: `a-${Date.now()}`,
      role: "assistant",
      content:
        "Понял задачу. Предлагаю править активный файл через diff и проверить сборку перед деплоем. Если нужно — откройте превью сайта.",
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, aiMsg]);
    toast.success("Ответ ИИ получен");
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
