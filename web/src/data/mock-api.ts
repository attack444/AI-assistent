import { sleep } from '@/lib/utils'
import type { AiLogEntry, NeobrainUser, ServerHealth, SiteSummary } from './types'

/**
 * In-memory stand-in for the real hosting API. Every call is deliberately
 * slow enough for the skeleton states to be visible, and a few calls fail on
 * purpose so error toasts have something honest to report.
 */

const LATENCY = { fast: 450, normal: 800, slow: 1400 }

function minutesAgo(minutes: number) {
  return new Date(Date.now() - minutes * 60_000).toISOString()
}

function daysAgo(days: number) {
  return new Date(Date.now() - days * 86_400_000).toISOString()
}

let dockerRunning = true
let health: ServerHealth = {
  hostname: 'vps-neobrain-01',
  region: 'Москва · MSK-1',
  uptime: '42 дня 06:18',
  load: [0.62, 0.71, 0.58],
  checkedAt: new Date().toISOString(),
  metrics: [
    {
      id: 'cpu',
      label: 'Загрузка CPU',
      percent: 38,
      detail: '8 vCPU · средняя за 5 минут',
      trend: 'up',
      trendValue: '+4%',
      status: 'ok',
    },
    {
      id: 'ram',
      label: 'Свободно RAM',
      percent: 61,
      detail: '19.5 / 32 ГБ свободно',
      trend: 'down',
      trendValue: '-1.2 ГБ',
      status: 'ok',
    },
    {
      id: 'disk',
      label: 'Место на диске',
      percent: 78,
      detail: '312 / 400 ГБ занято',
      trend: 'up',
      trendValue: '+6 ГБ за неделю',
      status: 'warn',
    },
  ],
}

const users: NeobrainUser[] = [
  {
    id: 'usr_01',
    name: 'Анна Ковалёва',
    email: 'anna@studio-mint.ru',
    plan: 'Pro',
    status: 'active',
    amount: 2490,
    projects: 4,
    registeredAt: daysAgo(1),
  },
  {
    id: 'usr_02',
    name: 'Игорь Дьяченко',
    email: 'igor.d@5mb2.ru',
    plan: 'Team',
    status: 'active',
    amount: 7900,
    projects: 11,
    registeredAt: daysAgo(2),
  },
  {
    id: 'usr_03',
    name: 'Мария Тихонова',
    email: 'm.tikhonova@gmail.com',
    plan: 'Free',
    status: 'trial',
    amount: 0,
    projects: 1,
    registeredAt: daysAgo(3),
  },
  {
    id: 'usr_04',
    name: 'Павел Ершов',
    email: 'pavel@ershov.dev',
    plan: 'Pro',
    status: 'past_due',
    amount: 2490,
    projects: 3,
    registeredAt: daysAgo(5),
  },
  {
    id: 'usr_05',
    name: 'Ольга Селезнёва',
    email: 'olga@neobrain.site',
    plan: 'Enterprise',
    status: 'active',
    amount: 24900,
    projects: 27,
    registeredAt: daysAgo(6),
  },
  {
    id: 'usr_06',
    name: 'Дмитрий Раков',
    email: 'rakov@indieforge.io',
    plan: 'Free',
    status: 'canceled',
    amount: 0,
    projects: 0,
    registeredAt: daysAgo(8),
  },
  {
    id: 'usr_07',
    name: 'Екатерина Лисицына',
    email: 'kate.lis@yandex.ru',
    plan: 'Pro',
    status: 'trial',
    amount: 0,
    projects: 2,
    registeredAt: daysAgo(9),
  },
]

const site: SiteSummary = {
  domain: '5mb2.ru',
  state: 'online',
  wordpressVersion: '6.7.1',
  entries: [
    {
      id: 'ent_01',
      title: 'Патч 1.4: новый режим «Ночная охота»',
      slug: 'patch-1-4-night-hunt',
      type: 'Релиз',
      status: 'draft',
      views: 0,
      updatedAt: minutesAgo(28),
    },
    {
      id: 'ent_02',
      title: 'Как мы снизили стоимость лида в 3 раза',
      slug: 'case-lead-cost',
      type: 'Кейс',
      status: 'published',
      views: 4820,
      updatedAt: daysAgo(2),
    },
    {
      id: 'ent_03',
      title: 'Итоги летнего геймджема',
      slug: 'summer-gamejam',
      type: 'Новость',
      status: 'draft',
      views: 0,
      updatedAt: minutesAgo(95),
    },
    {
      id: 'ent_04',
      title: 'Обновление лендинга студии',
      slug: 'landing-refresh',
      type: 'Новость',
      status: 'scheduled',
      views: 0,
      updatedAt: daysAgo(1),
    },
  ],
}

const aiLogs: AiLogEntry[] = [
  {
    id: 'log_01',
    createdAt: minutesAgo(2),
    level: 'info',
    model: 'llama3.1:8b',
    route: '/api/agent/run',
    user: 'anna@studio-mint.ru',
    tokens: 3184,
    costRub: 1.9,
    latencyMs: 2140,
  },
  {
    id: 'log_02',
    createdAt: minutesAgo(9),
    level: 'warn',
    model: 'gpt-4o-mini',
    route: '/api/seo/audit',
    user: 'igor.d@5mb2.ru',
    tokens: 12840,
    costRub: 14.2,
    latencyMs: 8850,
  },
  {
    id: 'log_03',
    createdAt: minutesAgo(21),
    level: 'error',
    model: 'llama3.1:70b',
    route: '/api/agent/quote',
    user: 'pavel@ershov.dev',
    tokens: 0,
    costRub: 0,
    latencyMs: 30000,
  },
  {
    id: 'log_04',
    createdAt: minutesAgo(34),
    level: 'info',
    model: 'nomic-embed-text',
    route: '/api/index/rebuild',
    user: 'system',
    tokens: 51200,
    costRub: 3.4,
    latencyMs: 12400,
  },
  {
    id: 'log_05',
    createdAt: minutesAgo(58),
    level: 'info',
    model: 'gpt-4o-mini',
    route: '/api/public/chat',
    user: 'guest',
    tokens: 940,
    costRub: 0.8,
    latencyMs: 1180,
  },
]

function drift(value: number, delta: number, min = 2, max = 98) {
  return Math.min(max, Math.max(min, Math.round(value + delta)))
}

export const mockApi = {
  async getHealth(): Promise<ServerHealth> {
    await sleep(LATENCY.normal)
    health = {
      ...health,
      checkedAt: new Date().toISOString(),
      load: [
        Number((0.4 + Math.random() * 0.8).toFixed(2)),
        Number((0.4 + Math.random() * 0.6).toFixed(2)),
        Number((0.3 + Math.random() * 0.5).toFixed(2)),
      ],
      metrics: health.metrics.map((metric) => {
        const percent = drift(metric.percent, (Math.random() - 0.5) * 10)
        const critical = metric.id === 'ram' ? percent < 15 : percent > 90
        const warn = metric.id === 'ram' ? percent < 30 : percent > 75
        return {
          ...metric,
          percent,
          detail:
            metric.id === 'ram'
              ? `${((percent / 100) * 32).toFixed(1)} / 32 ГБ свободно`
              : metric.id === 'disk'
                ? `${Math.round((percent / 100) * 400)} / 400 ГБ занято`
                : '8 vCPU · средняя за 5 минут',
          status: critical ? 'critical' : warn ? 'warn' : 'ok',
        }
      }),
    }
    return health
  },

  async getUsers(): Promise<NeobrainUser[]> {
    await sleep(LATENCY.slow)
    return users.map((user) => ({ ...user }))
  },

  async extendSubscription(userId: string): Promise<NeobrainUser> {
    await sleep(LATENCY.normal)
    const user = users.find((item) => item.id === userId)
    if (!user) throw new Error('Ошибка: пользователь не найден')
    user.status = 'active'
    return { ...user }
  },

  async blockUser(userId: string): Promise<NeobrainUser> {
    await sleep(LATENCY.fast)
    const user = users.find((item) => item.id === userId)
    if (!user) throw new Error('Ошибка: пользователь не найден')
    user.status = 'canceled'
    return { ...user }
  },

  async getSite(): Promise<SiteSummary> {
    await sleep(LATENCY.normal)
    return { ...site, entries: site.entries.map((entry) => ({ ...entry })) }
  },

  async publishEntry(entryId: string): Promise<string> {
    await sleep(LATENCY.normal)
    const entry = site.entries.find((item) => item.id === entryId)
    if (!entry) throw new Error('Ошибка: материал не найден')
    entry.status = 'published'
    entry.updatedAt = new Date().toISOString()
    return entry.title
  },

  async syncWordpress(): Promise<string> {
    await sleep(LATENCY.slow)
    // Offline sites cannot be reached — a real, reproducible failure path.
    if (site.state === 'offline') {
      throw new Error('Ошибка: сайт 5mb2.ru недоступен, синхронизация отменена')
    }
    return `Синхронизировано ${site.entries.length} материалов`
  },

  async toggleSiteState(): Promise<SiteSummary['state']> {
    await sleep(LATENCY.fast)
    site.state = site.state === 'online' ? 'offline' : 'online'
    return site.state
  },

  async getAiLogs(): Promise<AiLogEntry[]> {
    await sleep(LATENCY.normal)
    return aiLogs.map((entry) => ({ ...entry }))
  },

  // --- IDE -----------------------------------------------------------

  isDockerRunning() {
    return dockerRunning
  },

  async toggleDocker(): Promise<boolean> {
    await sleep(LATENCY.normal)
    dockerRunning = !dockerRunning
    return dockerRunning
  },

  async deployPreview(): Promise<string> {
    await sleep(LATENCY.slow)
    if (!dockerRunning) {
      throw new Error('Ошибка: Docker-контейнер остановлен — запустите его перед деплоем')
    }
    return 'https://preview.neobrain.site/r/8f31c2'
  },

  async saveFile(path: string): Promise<string> {
    await sleep(LATENCY.fast)
    return path
  },
}
