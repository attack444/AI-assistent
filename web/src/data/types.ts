export type MetricTrend = 'up' | 'down' | 'flat'

export type ServerMetric = {
  id: 'cpu' | 'ram' | 'disk'
  label: string
  /** 0–100, what the progress bar renders. */
  percent: number
  /** Human readable value, e.g. "12.4 / 32 ГБ". */
  detail: string
  trend: MetricTrend
  trendValue: string
  /** Drives the colour of the bar. */
  status: 'ok' | 'warn' | 'critical'
}

export type ServerHealth = {
  hostname: string
  region: string
  uptime: string
  load: [number, number, number]
  metrics: ServerMetric[]
  checkedAt: string
}

export type SubscriptionStatus = 'active' | 'trial' | 'past_due' | 'canceled'

export type NeobrainUser = {
  id: string
  name: string
  email: string
  plan: 'Free' | 'Pro' | 'Team' | 'Enterprise'
  status: SubscriptionStatus
  amount: number
  projects: number
  registeredAt: string
}

export type SiteEntry = {
  id: string
  title: string
  slug: string
  type: 'Новость' | 'Релиз' | 'Кейс'
  status: 'published' | 'draft' | 'scheduled'
  views: number
  updatedAt: string
}

export type SiteSummary = {
  domain: string
  state: 'online' | 'offline'
  wordpressVersion: string
  entries: SiteEntry[]
}

export type AiLogLevel = 'info' | 'warn' | 'error'

export type AiLogEntry = {
  id: string
  createdAt: string
  level: AiLogLevel
  model: string
  route: string
  user: string
  tokens: number
  costRub: number
  latencyMs: number
}
