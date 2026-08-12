export type FileNode = {
  kind: 'file'
  id: string
  name: string
  path: string
  content: string
}

export type FolderNode = {
  kind: 'folder'
  id: string
  name: string
  path: string
  children: TreeNode[]
}

export type TreeNode = FileNode | FolderNode

const heroTsx = `import { ArrowRight } from 'lucide-react'

import { Button } from '@/components/ui/button'

export function Hero() {
  return (
    <section className="mx-auto max-w-5xl px-4 py-24 text-center">
      <p className="text-primary text-sm font-medium">Neobrain · ИИ для бизнеса</p>
      <h1 className="mt-4 text-5xl font-semibold tracking-tight">
        Собирайте сайты вместе с ИИ-агентом
      </h1>
      <p className="text-muted-foreground mx-auto mt-4 max-w-2xl">
        Опишите задачу словами — агент напишет код, поднимет контейнер
        и отдаст ссылку на превью через минуту.
      </p>
      <Button size="lg" className="mt-8">
        Попробовать бесплатно
        <ArrowRight />
      </Button>
    </section>
  )
}
`

const pricingTsx = `import { Check } from 'lucide-react'

const plans = [
  { name: 'Free', price: 0, limit: '1 проект' },
  { name: 'Pro', price: 2490, limit: '10 проектов' },
  { name: 'Team', price: 7900, limit: 'Без лимитов' },
]

export function PricingTable() {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {plans.map((plan) => (
        <article key={plan.name} className="rounded-lg border p-6">
          <h3 className="font-semibold">{plan.name}</h3>
          <p className="mt-2 text-3xl font-semibold tabular-nums">{plan.price} ₽</p>
          <p className="text-muted-foreground mt-1 text-sm">{plan.limit}</p>
          <ul className="mt-4 space-y-2 text-sm">
            <li className="flex items-center gap-2">
              <Check className="size-4" /> ИИ-агент и деплой
            </li>
          </ul>
        </article>
      ))}
    </div>
  )
}
`

const agentTs = `import { llmGateway } from '../lib/gateway'

export type AgentRequest = {
  projectId: string
  prompt: string
  model?: string
}

// Каждый вызов проходит через шлюз: он считает токены и стоимость в рублях.
export async function runAgent(request: AgentRequest) {
  const started = Date.now()

  const answer = await llmGateway.complete({
    model: request.model ?? 'llama3.1:8b',
    prompt: request.prompt,
    projectId: request.projectId,
  })

  return {
    answer: answer.text,
    tokens: answer.tokens,
    costRub: answer.costRub,
    latencyMs: Date.now() - started,
  }
}
`

const indexTsx = `import { Hero } from '../components/Hero'
import { PricingTable } from '../components/PricingTable'

export default function LandingPage() {
  return (
    <main>
      <Hero />
      <section className="mx-auto max-w-5xl px-4 pb-24">
        <PricingTable />
      </section>
    </main>
  )
}
`

const globalsCss = `:root {
  --background: #ffffff;
  --foreground: #18181b;
  --primary: #7c3aed;
  --radius: 8px;
}

.dark {
  --background: #09090b;
  --foreground: #fafafa;
  --primary: #a78bfa;
}

body {
  background: var(--background);
  color: var(--foreground);
  font-family: 'Inter Variable', system-ui, sans-serif;
}
`

const packageJson = `{
  "name": "neobrain-site",
  "private": true,
  "version": "1.4.0",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "lucide-react": "^1.31.0",
    "react": "^19.2.8",
    "react-dom": "^19.2.8"
  }
}
`

const readmeMd = `# neobrain.site

Лендинг и кабинет Neobrain.

## Запуск

- npm install
- npm run dev

## Деплой

Кнопка **Развернуть сайт для проверки** собирает Docker-образ
и отдаёт временную ссылку на превью.
`

const dockerfileText = `FROM node:22-alpine

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

COPY . .
RUN npm run build

EXPOSE 3000
CMD ["npm", "run", "preview"]
`

export const projectTree: TreeNode[] = [
  {
    kind: 'folder',
    id: 'src',
    name: 'src',
    path: 'src',
    children: [
      {
        kind: 'folder',
        id: 'src/components',
        name: 'components',
        path: 'src/components',
        children: [
          {
            kind: 'file',
            id: 'src/components/Hero.tsx',
            name: 'Hero.tsx',
            path: 'src/components/Hero.tsx',
            content: heroTsx,
          },
          {
            kind: 'file',
            id: 'src/components/PricingTable.tsx',
            name: 'PricingTable.tsx',
            path: 'src/components/PricingTable.tsx',
            content: pricingTsx,
          },
        ],
      },
      {
        kind: 'folder',
        id: 'src/pages',
        name: 'pages',
        path: 'src/pages',
        children: [
          {
            kind: 'file',
            id: 'src/pages/index.tsx',
            name: 'index.tsx',
            path: 'src/pages/index.tsx',
            content: indexTsx,
          },
        ],
      },
      {
        kind: 'folder',
        id: 'src/api',
        name: 'api',
        path: 'src/api',
        children: [
          {
            kind: 'file',
            id: 'src/api/agent.ts',
            name: 'agent.ts',
            path: 'src/api/agent.ts',
            content: agentTs,
          },
        ],
      },
      {
        kind: 'folder',
        id: 'src/styles',
        name: 'styles',
        path: 'src/styles',
        children: [
          {
            kind: 'file',
            id: 'src/styles/globals.css',
            name: 'globals.css',
            path: 'src/styles/globals.css',
            content: globalsCss,
          },
        ],
      },
    ],
  },
  {
    kind: 'file',
    id: 'package.json',
    name: 'package.json',
    path: 'package.json',
    content: packageJson,
  },
  {
    kind: 'file',
    id: 'Dockerfile',
    name: 'Dockerfile',
    path: 'Dockerfile',
    content: dockerfileText,
  },
  {
    kind: 'file',
    id: 'README.md',
    name: 'README.md',
    path: 'README.md',
    content: readmeMd,
  },
]

export function flattenFiles(nodes: TreeNode[] = projectTree): FileNode[] {
  return nodes.flatMap((node) =>
    node.kind === 'folder' ? flattenFiles(node.children) : [node],
  )
}

export function findFile(path: string): FileNode | undefined {
  return flattenFiles().find((file) => file.path === path)
}
