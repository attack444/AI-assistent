import { cn } from "@/lib/utils";

/**
 * Пульсирующая серая заглушка — показывается вместо реального контента,
 * пока данные ещё загружаются из БД/API, чтобы интерфейс не "прыгал".
 */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("bg-muted animate-pulse rounded-md", className)}
      {...props}
    />
  );
}

export { Skeleton };
