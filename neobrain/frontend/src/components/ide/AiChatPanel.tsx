import { useEffect, useRef, useState } from "react"
import { LoadingButton } from "@/components/common/LoadingButton"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

export interface ChatMessage {
  id: string
  role: "user" | "assistant"
  content: string
}

interface AiChatPanelProps {
  messages: ChatMessage[]
  onSend: (text: string) => Promise<void>
  sending?: boolean
}

export function AiChatPanel({ messages, onSend, sending }: AiChatPanelProps) {
  const [input, setInput] = useState("")
  const bottomRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [input])

  const handleSubmit = async () => {
    const text = input.trim()
    if (!text || sending) return
    setInput("")
    await onSend(text)
  }

  return (
    <div className="flex h-full min-h-0 flex-col border border-border rounded-lg bg-card overflow-hidden">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold">ИИ-агент</h2>
        <p className="text-xs text-muted-foreground">Помощник в разработке</p>
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="space-y-3 p-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={cn(
                "rounded-lg px-3 py-2 text-sm max-w-[95%]",
                msg.role === "user"
                  ? "ml-auto bg-primary text-primary-foreground"
                  : "mr-auto bg-muted text-foreground"
              )}
            >
              {msg.content}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      </ScrollArea>

      <div className="border-t border-border p-3 space-y-2">
        <Textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Сообщение агенту..."
          rows={1}
          className="min-h-[44px] resize-none"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              handleSubmit()
            }
          }}
        />
        <LoadingButton
          className="w-full"
          loading={sending}
          loadingText="Отправка..."
          onClick={handleSubmit}
          disabled={!input.trim()}
        >
          Отправить
        </LoadingButton>
      </div>
    </div>
  )
}
