import { useEffect, useState } from "react";
import { Loader2, Rocket } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAsyncAction } from "@/hooks/use-async-action";
import { formatRelativeTime, gameReleases } from "@/data/mock-admin";

export function GamesPage() {
  const [isLoading, setIsLoading] = useState(true);
  const [publishing, setPublishing] = useState<string | null>(null);

  useEffect(() => {
    const timeout = setTimeout(() => setIsLoading(false), 1000);
    return () => clearTimeout(timeout);
  }, []);

  const { run: publish } = useAsyncAction(async (id: string, title: string) => {
    setPublishing(id);
    await new Promise((resolve) => setTimeout(resolve, 900));
    toast.success(`Новость «${title}» успешно опубликована!`);
    setPublishing(null);
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Управление 5mb2.ru
        </h1>
        <p className="text-sm text-muted-foreground">
          Анонсы, релизы и патчи игровой студии.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Черновики и публикации</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto thin-scrollbar">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Заголовок</TableHead>
                <TableHead>Тип</TableHead>
                <TableHead>Дата</TableHead>
                <TableHead>Статус</TableHead>
                <TableHead className="w-40" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading
                ? Array.from({ length: 3 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell><Skeleton className="h-4 w-48" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-14" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                      <TableCell><Skeleton className="h-8 w-28 rounded-md" /></TableCell>
                    </TableRow>
                  ))
                : gameReleases.map((release) => (
                    <TableRow key={release.id}>
                      <TableCell className="font-medium">{release.title}</TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {release.type}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {formatRelativeTime(release.publishedAt)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            release.published
                              ? "border-success/20 bg-success/10 text-success"
                              : "border-muted-foreground/20 text-muted-foreground"
                          }
                        >
                          {release.published ? "Опубликовано" : "Черновик"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant={release.published ? "outline" : "default"}
                          disabled={publishing === release.id}
                          onClick={() => publish(release.id, release.title)}
                        >
                          {publishing === release.id ? (
                            <Loader2 className="animate-spin" />
                          ) : (
                            <Rocket />
                          )}
                          {release.published ? "Обновить" : "Опубликовать"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
