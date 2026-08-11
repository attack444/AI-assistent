// Совпадает с next.config.ts basePath — тот же build-time env var.
// Next.js сам подставляет basePath в <Link>/router.push, но НЕ подставляет
// его в «сырые» fetch()/window.location — эти места вручную префиксуем этой
// константой.
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
