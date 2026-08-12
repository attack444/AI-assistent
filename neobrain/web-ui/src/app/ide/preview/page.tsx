import Link from "next/link";
import { Button } from "@/components/ui/button";

export const metadata = {
  title: "Preview",
};

export default function IdePreviewPage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background p-6 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
        NB
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">Превью сайта</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        Здесь будет live-превью контейнера проекта. Контейнер Docker помечен
        как Online в IDE.
      </p>
      <Button asChild variant="outline">
        <Link href="/ide">Вернуться в IDE</Link>
      </Button>
    </div>
  );
}
