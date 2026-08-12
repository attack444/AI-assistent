"use client";

import { ExternalLinkIcon, Gamepad2Icon, SendIcon } from "lucide-react";

import { ActionButton } from "@/components/action-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useApi } from "@/hooks/use-api";
import { useAsyncAction } from "@/hooks/use-async-action";
import { formatNumber, formatRelative } from "@/lib/format";
import { RELEASE_KIND_TONES, RELEASE_STATE_TONES } from "@/lib/labels";
import type { GameRelease } from "@/lib/types";

export function ReleasesBoard() {
  const { data, isLoading, error, mutate, reload } = useApi<{
    releases: GameRelease[];
  }>("/api/admin/releases");

  const drafts = data?.releases.filter((item) => item.state === "draft").length ?? 0;

  return (
    <div data-brand="fivemb2" className="flex flex-col gap-4">
      <Card className="overflow-hidden">
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-gradient text-white">
              <Gamepad2Icon className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="truncate font-heading text-base font-medium">
                5mb2.ru — студия игр
              </p>
              <p className="truncate text-sm text-muted-foreground">
                {isLoading
                  ? "Считаем черновики…"
                  : `${drafts} черновик(ов) ждут публикации`}
              </p>
            </div>
          </div>
          <Button asChild variant="outline" size="sm" className="self-start">
            <a href="https://5mb2.ru" target="_blank" rel="noreferrer">
              Открыть сайт
              <ExternalLinkIcon data-icon="inline-end" />
            </a>
          </Button>
        </CardContent>
      </Card>

      <Card className="gap-0 pb-0">
        <CardHeader className="border-b pb-4">
          <CardTitle>Анонсы, релизы и патчи</CardTitle>
          <CardDescription>
            Публикация отправляет материал в ленту 5mb2.ru и рассылку подписчикам
          </CardDescription>
        </CardHeader>

        <CardContent className="px-0">
          {error ? (
            <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
              <p className="text-sm text-destructive">
                Не удалось загрузить материалы: {error}
              </p>
              <Button variant="outline" size="sm" onClick={() => reload()}>
                Повторить
              </Button>
            </div>
          ) : (
            <Table className="min-w-[760px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Материал</TableHead>
                  <TableHead>Тип</TableHead>
                  <TableHead>Статус</TableHead>
                  <TableHead className="text-right">Просмотры</TableHead>
                  <TableHead className="text-right">Обновлён</TableHead>
                  <TableHead className="pr-4 text-right">Действие</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading || !data
                  ? Array.from({ length: 5 }, (_, index) => (
                      <RowSkeleton key={index} />
                    ))
                  : data.releases.map((release) => (
                      <TableRow key={release.id}>
                        <TableCell className="py-2.5 pl-4">
                          <p className="max-w-[26rem] truncate text-sm font-medium">
                            {release.title}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {release.game} · v{release.version}
                          </p>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={RELEASE_KIND_TONES[release.kind].className}
                          >
                            {RELEASE_KIND_TONES[release.kind].label}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={RELEASE_STATE_TONES[release.state].className}
                          >
                            {RELEASE_STATE_TONES[release.state].label}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {release.views ? formatNumber(release.views) : "—"}
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground">
                          {formatRelative(release.updatedAt)}
                        </TableCell>
                        <TableCell className="pr-4 text-right">
                          <PublishButton
                            release={release}
                            onPublished={(updated) =>
                              mutate((current) =>
                                current
                                  ? {
                                      releases: current.releases.map((item) =>
                                        item.id === updated.id ? updated : item
                                      ),
                                    }
                                  : current
                              )
                            }
                          />
                        </TableCell>
                      </TableRow>
                    ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function PublishButton({
  release,
  onPublished,
}: {
  release: GameRelease;
  onPublished: (release: GameRelease) => void;
}) {
  const { run, isPending } = useAsyncAction(
    async () => {
      const response = await fetch(`/api/admin/releases/${release.id}/publish`, {
        method: "POST",
      });

      const payload = (await response.json()) as {
        release?: GameRelease;
        message?: string;
      };

      if (!response.ok || !payload.release) {
        throw new Error(payload.message ?? "Публикация не удалась");
      }

      onPublished(payload.release);
      return payload.release;
    },
    {
      pending: "Публикуем материал…",
      success: "Новость успешно опубликована!",
      error: (cause) =>
        `Ошибка: ${cause instanceof Error ? cause.message : "публикация не удалась"}`,
    }
  );

  const published = release.state === "published";

  return (
    <ActionButton
      size="sm"
      variant={published ? "outline" : "default"}
      disabled={published}
      isPending={isPending}
      pendingLabel="Публикуем…"
      onClick={() => void run()}
    >
      {!published && <SendIcon data-icon="inline-start" />}
      {published ? "Опубликовано" : "Опубликовать"}
    </ActionButton>
  );
}

function RowSkeleton() {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell className="py-2.5 pl-4">
        <Skeleton className="h-3.5 w-72" />
        <Skeleton className="mt-1.5 h-3 w-32" />
      </TableCell>
      <TableCell>
        <Skeleton className="h-5 w-16 rounded-full" />
      </TableCell>
      <TableCell>
        <Skeleton className="h-5 w-24 rounded-full" />
      </TableCell>
      <TableCell>
        <Skeleton className="ml-auto h-3.5 w-14" />
      </TableCell>
      <TableCell>
        <Skeleton className="ml-auto h-3.5 w-20" />
      </TableCell>
      <TableCell className="pr-4">
        <Skeleton className="ml-auto h-7 w-28 rounded-lg" />
      </TableCell>
    </TableRow>
  );
}
