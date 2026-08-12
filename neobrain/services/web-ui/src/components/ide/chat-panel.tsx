import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Bot, Loader2, Send, Sparkles, User } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAsyncAction } from "@/hooks/use-async-action";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "@/lib/ide-mock-data";

function ChatBubble({ message }: { message: ChatMessage }) {
  const isUser = message.role === "user";
  return (
    <div
      className={cn(
        "flex w-full items-start gap-2",
        isUser && "flex-row-reverse",
      )}
    >
      <div
        className={cn(
          "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full",
          isUser
            ? "bg-secondary text-secondary-foreground"
            : "bg-primary text-primary-foreground",
        )}
      >
        {isUser ? <User className="size-3.5" /> : <Bot className="size-3.5" />}
      </div>
      <div
        className={cn(
          "max-w-[85%] rounded-lg px-3 py-2 text-sm leading-relaxed",
          isUser
            ? "bg-secondary text-secondary-foreground"
            : "bg-primary/10 text-foreground",
        )}
      >
        <p className="whitespace-pre-wrap break-words">{message.text}</p>
        <span className="mt-1 block text-[11px] text-muted-foreground">
          {message.time}
        </span>
      </div>
    </div>
  );
}

export function ChatPanel({
  messages,
  onSend,
}: {
  messages: ChatMessage[];
  onSend: (text: string) => Promise<void> | void;
}) {
  const [draft, setDraft] = useState("");
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Автопрокрутка окна сообщений вниз при появлении нового сообщения
  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  // Textarea увеличивается по высоте при переносе строки
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  const { run: handleSend, isPending } = useAsyncAction(async () => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    try {
      await onSend(text);
    } catch {
      toast.error("Ошибка", { description: "ИИ-агент не ответил, попробуйте ещё раз." });
    }
  });

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
        <Sparkles className="size-4 text-primary" />
        <p className="text-sm font-medium">ИИ-агент</p>
        <span className="ml-auto flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success">
          <span className="size-1.5 rounded-full bg-success" /> онлайн
        </span>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-3 py-3">
        {messages.map((message) => (
          <ChatBubble key={message.id} message={message} />
        ))}
        {isPending && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> агент печатает...
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      <div className="border-t border-border p-3">
        <div className="flex items-end gap-2">
          <Textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Спросите ИИ-агента о правках кода... (Shift+Enter — новая строка)"
            className="max-h-40 min-h-10"
            disabled={isPending}
          />
          <Button
            size="icon"
            aria-label="Отправить сообщение"
            onClick={() => handleSend()}
            disabled={isPending || draft.trim().length === 0}
          >
            {isPending ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Send />
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
