const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
})

const timeFormatter = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

export function formatDate(iso: string) {
  return dateFormatter.format(new Date(iso))
}

export function formatTime(iso: string) {
  return timeFormatter.format(new Date(iso))
}

export function formatBytes(gb: number) {
  return `${gb.toFixed(1)} ГБ`
}

export function formatPercent(value: number) {
  return `${Math.round(value)}%`
}

export function formatRub(value: number) {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    maximumFractionDigits: 0,
  }).format(value)
}

/** "3 минуты назад" style relative labels for logs and activity feeds. */
export function formatRelative(iso: string, now = Date.now()) {
  const diffSeconds = Math.round((new Date(iso).getTime() - now) / 1000)
  const rtf = new Intl.RelativeTimeFormat('ru-RU', { numeric: 'auto' })
  const thresholds: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['second', 60],
    ['minute', 60],
    ['hour', 24],
    ['day', 30],
    ['month', 12],
  ]

  let value = diffSeconds
  for (const [unit, limit] of thresholds) {
    if (Math.abs(value) < limit) return rtf.format(value, unit)
    value = Math.round(value / limit)
  }
  return rtf.format(value, 'year')
}
