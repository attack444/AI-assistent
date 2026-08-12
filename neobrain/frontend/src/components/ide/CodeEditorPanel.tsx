import Editor from "@monaco-editor/react"
import { X } from "lucide-react"
import { useTheme } from "@/components/layout/ThemeProvider"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export interface OpenTab {
  path: string
  content: string
}

interface CodeEditorPanelProps {
  tabs: OpenTab[]
  activeTab: string
  onTabSelect: (path: string) => void
  onTabClose: (path: string) => void
  onChange: (path: string, value: string) => void
}

function langFromPath(path: string) {
  if (path.endsWith(".tsx")) return "typescript"
  if (path.endsWith(".ts")) return "typescript"
  if (path.endsWith(".js")) return "javascript"
  if (path.endsWith(".json")) return "json"
  if (path.endsWith(".css")) return "css"
  return "plaintext"
}

export function CodeEditorPanel({
  tabs,
  activeTab,
  onTabSelect,
  onTabClose,
  onChange,
}: CodeEditorPanelProps) {
  const { theme } = useTheme()
  const current = tabs.find((t) => t.path === activeTab)

  return (
    <div className="flex h-full min-h-0 flex-col border border-border rounded-lg bg-card overflow-hidden">
      <div className="flex items-center gap-1 overflow-x-auto border-b border-border bg-muted/30 px-1 py-1">
        {tabs.map((tab) => {
          const name = tab.path.split("/").pop() || tab.path
          const active = tab.path === activeTab
          return (
            <div
              key={tab.path}
              className={cn(
                "group flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs",
                active ? "bg-background shadow-sm" : "hover:bg-background/60"
              )}
            >
              <button type="button" onClick={() => onTabSelect(tab.path)} className="truncate max-w-[120px]">
                {name}
              </button>
              <Button
                variant="ghost"
                size="icon"
                className="size-5 opacity-60 hover:opacity-100"
                onClick={() => onTabClose(tab.path)}
                aria-label={`Закрыть ${name}`}
              >
                <X className="size-3" />
              </Button>
            </div>
          )
        })}
      </div>
      <div className="min-h-0 flex-1">
        {current ? (
          <Editor
            height="100%"
            language={langFromPath(current.path)}
            value={current.content}
            theme={theme === "dark" ? "vs-dark" : "light"}
            onChange={(v) => onChange(current.path, v ?? "")}
            options={{
              minimap: { enabled: false },
              fontSize: 13,
              fontFamily: "ui-monospace, monospace",
              scrollBeyondLastLine: false,
              padding: { top: 12 },
            }}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Выберите файл в дереве
          </div>
        )}
      </div>
    </div>
  )
}

export const DEMO_FILE_CONTENTS: Record<string, string> = {
  "src/main.tsx": `import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import App from "./components/App"
import "./index.css"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
)`,
  "src/components/App.tsx": `export default function App() {
  return (
    <main className="p-8">
      <h1>NeoBrain IDE</h1>
    </main>
  )
}`,
  "src/components/Header.tsx": `export function Header() {
  return <header>NeoBrain</header>
}`,
  "src/index.css": `@import "tailwindcss";`,
  "package.json": `{
  "name": "neobrain-app",
  "version": "1.0.0"
}`,
}
