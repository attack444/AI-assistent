export interface SystemHealth {
  cpuPercent: number
  ramFreeGb: number
  ramTotalGb: number
  diskUsedPercent: number
  dockerRunning: boolean
}

export interface AdminUser {
  id: string
  email: string
  displayName: string | null
  role: string
  balanceRub: number
  subscriptionStatus: "active" | "trial" | "expired" | "none"
  createdAt: string
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: "include" })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }))
    throw new Error(err.error || `HTTP ${res.status}`)
  }
  return res.json()
}

export async function getSystemHealth(): Promise<SystemHealth> {
  return fetchJson<SystemHealth>("/api/admin/system-health")
}

export async function getRecentUsers(): Promise<AdminUser[]> {
  const data = await fetchJson<{ users: AdminUser[] }>("/api/admin/users")
  return data.users
}
