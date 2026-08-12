import { Link } from "react-router-dom";
import { Ghost } from "lucide-react";

import { Button } from "@/components/ui/button";

export function NotFoundPage() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 bg-background px-4 text-center text-foreground">
      <Ghost className="size-10 text-muted-foreground" />
      <h1 className="text-2xl font-semibold tracking-tight">Страница не найдена</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        Похоже, такой страницы не существует. Проверьте адрес или вернитесь на главную.
      </p>
      <Button asChild>
        <Link to="/">На главную</Link>
      </Button>
    </div>
  );
}
