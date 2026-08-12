import { Link } from 'react-router-dom'
import { ArrowUpRight, Code2, Gamepad2, Server, Sparkles } from 'lucide-react'

import { ModeToggle } from '@/components/theme/mode-toggle'
import { useBrand } from '@/components/theme/use-brand'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

const products = [
  {
    to: '/admin',
    icon: Server,
    title: 'Хостинг-админка',
    description: 'Мониторинг VPS, пользователи Neobrain, публикации 5mb2.ru и логи ИИ.',
    accent: 'from-blue-500 to-cyan-400',
    tag: 'core',
  },
  {
    to: '/ide',
    icon: Code2,
    title: 'Neobrain IDE',
    description: 'Файловое дерево, редактор с подсветкой и чат с ИИ-агентом в трёх колонках.',
    accent: 'from-violet-500 to-indigo-400',
    tag: 'neobrain.site',
  },
  {
    to: '/admin/5mb2',
    icon: Gamepad2,
    title: 'Студия 5mb2.ru',
    description: 'Релизы, новости и синхронизация с WordPress в игровом акценте.',
    accent: 'from-orange-500 to-rose-500',
    tag: '5mb2.ru',
  },
]

export function HomePage() {
  useBrand('core')

  return (
    <div className="bg-background min-h-svh">
      <header className="flex h-14 items-center gap-2 border-b px-4 md:px-6">
        <span className="from-brand-from to-brand-to grid size-8 place-items-center rounded-lg bg-linear-to-br text-white">
          <Sparkles className="size-4" />
        </span>
        <span className="text-sm font-semibold tracking-tight">Neobrain Console</span>
        <div className="ml-auto">
          <ModeToggle />
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 py-12 md:py-20">
        <div className="brand-glow -mx-4 rounded-xl px-4 py-8 md:py-10">
          <Badge variant="default" className="gap-1">
            <Sparkles />
            Единая дизайн-система
          </Badge>
          <h1 className="mt-4 text-3xl font-semibold tracking-tight text-balance md:text-5xl">
            Интерфейс экосистемы <span className="text-brand-gradient">Neobrain</span>
          </h1>
          <p className="text-muted-foreground mt-4 max-w-2xl text-pretty">
            Тёмная и светлая темы, единые токены, скругления 8px и Inter — общий каркас для
            хостинг-админки, SaaS Neobrain и игровой студии 5mb2.ru.
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <Button asChild size="lg">
              <Link to="/admin">
                Открыть админку
                <ArrowUpRight />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to="/ide">Открыть IDE</Link>
            </Button>
          </div>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-3">
          {products.map((product) => (
            <Card key={product.to} className="group transition-colors hover:border-foreground/20">
              <CardHeader>
                <span
                  className={`grid size-9 place-items-center rounded-lg bg-linear-to-br ${product.accent} text-white`}
                >
                  <product.icon className="size-4.5" />
                </span>
                <CardTitle className="mt-3">{product.title}</CardTitle>
                <CardDescription>{product.description}</CardDescription>
              </CardHeader>
              <CardContent className="mt-auto">
                <Button asChild variant="ghost" size="sm" className="-ml-2">
                  <Link to={product.to}>
                    {product.tag}
                    <ArrowUpRight />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      </main>
    </div>
  )
}
