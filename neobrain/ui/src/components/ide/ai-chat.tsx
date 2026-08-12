"use client";

import * as React from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import { delay, type ChatMessage } from "@/lib/mock-data";

function AutoGrowTextarea({
  value,
  onChange,
  onSubmit,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
}) {
  const ref = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  return (
    <Textarea
      ref={ref}
      value={value}
      disabled={disabled}
      rows={1}
      placeholder="Сообщение агенту…"
      className="max-h-40 min-h-[40px] resize-none overflow-y-auto"
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          onSubmit();
        }
      }}
    />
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
  const [sending, setSending] = React.useState(false);
  const bottomRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setMessages(initialMessages);
  }, [initialMessages]);

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;

    setSending(true);
    setInput("");
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);

    try {
      await delay(900);
      const reply: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content:
          "Принял. Могу предложить правку в активном файле, объяснить структуру проекта или подготовить diff для проверки в Docker.",
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, reply]);
      toast.success("Ответ ИИ получен");
    } catch {
      toast.error("Ошибка: не удалось отправить запрос к ИИ");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col border-l border-border bg-background">
      <div className="flex h-10 items-center border-b border-border px-3">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Чат с ИИ-агентом
        </span>
      </div>

      <ScrollArea className="flex-1">
        <div className="space-y-3 p-3">
          {loading ? (
            <>
              <Skeleton className="ml-auto h-16 w-[80%] rounded-lg" />
              <Skeleton className="h-20 w-[85%] rounded-lg" />
              <Skeleton className="ml-auto h-12 w-[70%] rounded-lg" />
            </>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={cn(
                  "max-w-[92%] rounded-lg px-3 py-2 text-sm leading-relaxed",
                  m.role === "user"
                    ? "ml-auto bg-chat-user text-chat-user-foreground"
                    : "mr-auto bg-chat-ai text-chat-ai-foreground"
                )}
              >
                {m.content}
              </div>
            ))
          )}
          {sending ? (
            <div className="mr-auto max-w-[85%] space-y-2 rounded-lg bg-chat-ai p-3">
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-3 w-56" />
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>
      </ScrollArea>

      <div className="border-t border-border p-3">
        <div className="flex items-end gap-2">
          <AutoGrowTextarea
            value={input}
            onChange={setInput}
            onSubmit={() => void send()}
            disabled={sending || loading}
          />
          <Button
            size="default"
            loading={sending}
            disabled={!input.trim() || sending || loading}
            onClick={() => void send()}
            aria-label="Отправить"
          >
            {!sending ? <Send /> : null}
            Отправить
          </Button>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          Enter — отправить · Shift+Enter — новая строка
        </p>
      </div>
    </div>
  );
}
