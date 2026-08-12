import { createContext, use } from 'react'

export type ThemeMode = 'light' | 'dark' | 'system'
export type Brand = 'core' | 'neobrain' | '5mb2'

export type ThemeContextValue = {
  /** What the user picked — may be `system`. */
  mode: ThemeMode
  /** What is actually painted right now. */
  resolvedMode: 'light' | 'dark'
  brand: Brand
  setMode: (mode: ThemeMode) => void
  toggleMode: () => void
  setBrand: (brand: Brand) => void
}

export const ThemeContext = createContext<ThemeContextValue | null>(null)

export function useTheme() {
  const context = use(ThemeContext)
  if (!context) throw new Error('useTheme должен вызываться внутри <ThemeProvider>')
  return context
}

export const BRAND_LABELS: Record<Brand, string> = {
  core: 'Хостинг-админка',
  neobrain: 'Neobrain',
  '5mb2': '5mb2.ru',
}
