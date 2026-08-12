import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { getSystemHealth } from "@/api/admin"
import {
  AiChatPanel,
  type ChatMessage,
} from "@/components/ide/AiChatPanel"
import {
  CodeEditorPanel,
  DEMO_FILE_CONTENTS,
  type OpenTab,
} from "@/components/ide/CodeEditorPanel"
import { DEMO_FILE_TREE, FileTree } from "@/components/ide/FileTree"
import { IdeNavbar } from "@/components/ide/IdeNavbar"
import { useSiteVariant } from "@/hooks/useSiteVariant"

const INITIAL_TABS: OpenTab[] = [
  { path: "src/main.tsx", content: DEMO_FILE_CONTENTS["src/main.tsx"] },
]

export function IdePage() {
  useSiteVariant("neobrain")
  const [dockerRunning, setDockerRunning] = useState(false)
  const [deployLoading, setDeployLoading] = useState(false)
  const [tabs, setTabs] = useState<OpenTab[]>(INITIAL_TABS)
  const [activeTab, setActiveTab] = useState("src/main.tsx")
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content: "Привет! Я ИИ-агент NeoBrain. Помогу с кодом, деплоем и SEO.",
    },
  ])
  const [sending, setSending] = useState(false)

  useEffect(() => {
    getSystemHealth()
      .then((h) => setDockerRunning(h.dockerRunning))
      .catch(() => setDockerRunning(false))
  }, [])

  const openFile = (path: string) => {
    const existing = tabs.find((t) => t.path === path)
    if (existing) {
      setActiveTab(path)
      return
    }
    const content = DEMO_FILE_CONTENTS[path] ?? `// ${path}\n`
    setTabs((prev) => [...prev, { path, content }])
    setActiveTab(path)
  }

  const closeTab = (path: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.path !== path)
      if (activeTab === path && next.length > 0) {
        setActiveTab(next[next.length - 1].path)
      }
      return next
    })
  }

  const handleChange = (path: string, value: string) => {
    setTabs((prev) => prev.map((t) => (t.path === path ? { ...t, content: value } : t)))
  }

  const handleSend = useCallback(async (text: string) => {
    setSending(true)
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", content: text }
    setMessages((prev) => [...prev, userMsg])
    try {
      await new Promise((r) => setTimeout(r, 800))
      const reply: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: `Понял запрос: «${text}». В продакшене здесь будет вызов /api/agent/run.`,
      }
      setMessages((prev) => [...prev, reply])
      toast.success("Ответ агента получен")
    } catch {
      toast.error("Ошибка: не удалось отправить запрос к ИИ")
    } finally {
      setSending(false)
    }
  }, [])

  const handleDeploy = async () => {
    setDeployLoading(true)
    try {
      await new Promise((r) => setTimeout(r, 1200))
      toast.success("Сайт развёрнут для проверки!")
    } catch {
      toast.error("Ошибка развёртывания")
    } finally {
      setDeployLoading(false)
    }
  }

  return (
    <div className="flex h-svh max-h-svh w-full max-w-[100vw] flex-col overflow-hidden">
      <IdeNavbar
        dockerRunning={dockerRunning}
        onDeploy={handleDeploy}
        deployLoading={deployLoading}
      />
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 p-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2.5fr)_minmax(0,1.5fr)] lg:gap-3 lg:p-3">
        <section className="hidden min-h-0 md:flex md:flex-col md:min-h-[200px]">
          <div className="mb-1 text-xs font-medium text-muted-foreground px-1">Файлы</div>
          <div className="min-h-0 flex-1 rounded-lg border border-border bg-card overflow-hidden">
            <FileTree tree={DEMO_FILE_TREE} activeFile={activeTab} onSelect={openFile} />
          </div>
        </section>

        <section className="min-h-0 flex flex-col min-h-[240px] md:min-h-0">
          <div className="mb-1 text-xs font-medium text-muted-foreground px-1 hidden md:block">
            Редактор
          </div>
          <div className="min-h-0 flex-1">
            <CodeEditorPanel
              tabs={tabs}
              activeTab={activeTab}
              onTabSelect={setActiveTab}
              onTabClose={closeTab}
              onChange={handleChange}
            />
          </div>
        </section>

        <section className="min-h-0 flex flex-col min-h-[280px] md:min-h-0">
          <div className="mb-1 text-xs font-medium text-muted-foreground px-1 hidden md:block">
            Чат
          </div>
          <div className="min-h-0 flex-1">
            <AiChatPanel messages={messages} onSend={handleSend} sending={sending} />
          </div>
        </section>
      </div>
    </div>
  )
}
