import { useEffect } from 'react'

import { useTheme, type Brand } from './theme-context'

/** Applies a brand accent for as long as the calling screen is mounted. */
export function useBrand(brand: Brand) {
  const { setBrand } = useTheme()

  useEffect(() => {
    setBrand(brand)
  }, [brand, setBrand])
}
