import { useEffect } from "react"

export type SiteVariant = "admin" | "neobrain" | "5mb2"

export function useSiteVariant(site: SiteVariant) {
  useEffect(() => {
    document.documentElement.setAttribute("data-site", site)
    return () => {
      document.documentElement.removeAttribute("data-site")
    }
  }, [site])
}
