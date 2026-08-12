import { useCallback, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Code2, ExternalLink, FolderTree, MessageSquare, Save } from 'lucide-react'

import { useBrand } from '@/components/theme/use-brand'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAsyncAction } from '@/hooks/use-async-action'
import { useQuery } from '@/hooks/use-query'
import { mockApi } from '@/data/mock-api'
import { cn, sleep } from '@/lib/utils'
import { AiChat } from './components/ai-chat'
import { CodeEditor } from './components/code-editor'
import { EditorTabs, type OpenTab } from './components/editor-tabs'
import { FileTree } from './components/file-tree'
import { IdeNavbar } from './components/ide-navbar'
import { findFile, flattenFiles } from './data/project-files'

type MobileView = 'files' | 'code' | 'chat'

const DEFAULT_OPEN = ['src/components/Hero.tsx', 'src/pages/index.tsx']

function FileTreeSkeleton() {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center border-b px-3">
        <Skeleton className="h-3 w-20" />
      </div>
      <div className="flex flex-col gap-2 p-3">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <Skeleton key={index} className="h-4" style={{ width: `${55 + ((index * 13) % 35)}%` }} />
        ))}
      </div>
    </div>
  )
}

function EditorSkeleton() {
  return (
    <div className="flex flex-col gap-2 p-4">
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((index) => (
        <Skeleton key={index} className="h-3.5" style={{ width: `${35 + ((index * 17) % 55)}%` }} />
      ))}
    </div>
  )
}

export function IdePage() {
  useBrand('neobrain')

  const project = useQuery(async () => {
    await sleep(700)
    return flattenFiles()
  })

  const [openPaths, setOpenPaths] = useState<string[]>(DEFAULT_OPEN)
  const [activePath, setActivePath] = useState<string | undefined>(DEFAULT_OPEN[0])
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [mobileView, setMobileView] = useState<MobileView>('code')
  const [dockerRunning, setDockerRunning] = useState(mockApi.isDockerRunning())

  const dirtyPaths = useMemo(
    () =>
      new Set(
        Object.entries(drafts)
          .filter(([path, content]) => findFile(path)?.content !== content)
          .map(([path]) => path),
      ),
    [drafts],
  )

  const tabs: OpenTab[] = openPaths.map((path) => ({
    path,
    name: findFile(path)?.name ?? path,
    dirty: dirtyPaths.has(path),
  }))

  const activeContent =
    activePath === undefined ? '' : (drafts[activePath] ?? findFile(activePath)?.content ?? '')

  const openFile = useCallback((path: string) => {
    setOpenPaths((current) => (current.includes(path) ? current : [...current, path]))
    setActivePath(path)
    setMobileView('code')
  }, [])

  const closeFile = useCallback((path: string) => {
    setOpenPaths((current) => {
      const next = current.filter((item) => item !== path)
      setActivePath((active) => (active === path ? next[next.length - 1] : active))
      return next
    })
  }, [])

  const save = useAsyncAction(mockApi.saveFile, {
    successMessage: (path) => `Файл сохранён: ${path}`,
    onSuccess: (path) =>
      setDrafts((current) => {
        const next = { ...current }
        delete next[path]
        return next
      }),
  })

  const toggleDocker = useAsyncAction(mockApi.toggleDocker, {
    successMessage: (running) =>
      running ? 'Docker-контейнер запущен' : 'Docker-контейнер остановлен',
    onSuccess: setDockerRunning,
  })

  const deploy = useAsyncAction(mockApi.deployPreview, {
    successMessage: 'Превью развёрнуто',
    successDescription: (url) => url,
    onSuccess: (url) =>
      toast('Ссылка на превью готова', {
        description: url,
        action: {
          label: 'Открыть',
          onClick: () => window.open(url, '_blank', 'noopener'),
        },
        icon: <ExternalLink className="size-4" />,
      }),
  })

  const activeDirty = activePath !== undefined && dirtyPaths.has(activePath)

  return (
    <div className="bg-background flex h-svh flex-col overflow-hidden">
      <IdeNavbar
        dockerRunning={dockerRunning}
        dockerPending={toggleDocker.pending}
        onToggleDocker={() => void toggleDocker.run()}
        deployPending={deploy.pending}
        onDeploy={() => void deploy.run()}
      />

      <Tabs
        value={mobileView}
        onValueChange={(value) => setMobileView(value as MobileView)}
        className="shrink-0 border-b p-2 lg:hidden"
      >
        <TabsList className="w-full">
          <TabsTrigger value="files" className="flex-1">
            <FolderTree />
            Файлы
          </TabsTrigger>
          <TabsTrigger value="code" className="flex-1">
            <Code2 />
            Код
          </TabsTrigger>
          <TabsTrigger value="chat" className="flex-1">
            <MessageSquare />
            Агент
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* 20% / 50% / 30% on desktop, one panel at a time on mobile. */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.5fr)_minmax(0,1.5fr)]">
        <section
          aria-label="Файловое дерево"
          className={cn(
            'bg-surface min-h-0 min-w-0 border-r lg:block',
            mobileView === 'files' ? 'block' : 'hidden',
          )}
        >
          {project.loading ? (
            <FileTreeSkeleton />
          ) : (
            <FileTree activePath={activePath} modified={dirtyPaths} onOpen={openFile} />
          )}
        </section>

        <section
          aria-label="Редактор кода"
          className={cn(
            'flex min-h-0 min-w-0 flex-col border-r lg:flex',
            mobileView === 'code' ? 'flex' : 'hidden',
          )}
        >
          <EditorTabs
            tabs={tabs}
            activePath={activePath}
            onSelect={setActivePath}
            onClose={closeFile}
          />

          <div className="min-h-0 flex-1">
            {project.loading ? (
              <EditorSkeleton />
            ) : activePath ? (
              <CodeEditor
                path={activePath}
                value={activeContent}
                onChange={(value) =>
                  setDrafts((current) => ({ ...current, [activePath]: value }))
                }
              />
            ) : (
              <div className="text-muted-foreground flex h-full items-center justify-center p-6 text-center text-sm">
                Все вкладки закрыты. Выберите файл в проводнике слева.
              </div>
            )}
          </div>

          <div className="text-muted-foreground bg-surface flex h-9 shrink-0 items-center gap-3 border-t px-3 text-xs">
            <span className="truncate font-mono">{activePath ?? '—'}</span>
            <span className="ml-auto hidden shrink-0 tabular-nums sm:inline">
              {activeContent.split('\n').length} строк
            </span>
            <Button
              size="sm"
              variant={activeDirty ? 'default' : 'outline'}
              disabled={!activeDirty || save.pending}
              loading={save.pending}
              onClick={() => activePath && void save.run(activePath)}
            >
              {save.pending ? null : <Save />}
              Сохранить
            </Button>
          </div>
        </section>

        <section
          aria-label="Чат с ИИ-агентом"
          className={cn('min-h-0 min-w-0 lg:block', mobileView === 'chat' ? 'block' : 'hidden')}
        >
          <AiChat activePath={activePath} />
        </section>
      </div>
    </div>
  )
}
