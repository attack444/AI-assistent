"use client";

import { ContainerIcon } from "lucide-react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { DockerStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const STATES: Record<
  DockerStatus,
  { label: string; dot: string; text: string; hint: string; pulse: boolean }
> = {
  running: {
    label: "Docker: запущен",
    dot: "bg-success",
    text: "text-success",
    hint: "Контейнер sunduk-studio-preview отвечает на :3000",
    pulse: true,
  },
  starting: {
    label: "Docker: запускается",
    dot: "bg-warning",
    text: "text-warning",
    hint: "Идёт сборка образа и запуск контейнера",
    pulse: true,
  },
  stopped: {
    label: "Docker: остановлен",
    dot: "bg-destructive",
    text: "text-destructive",
    hint: "Превью не развёрнуто — нажмите «Развернуть сайт для проверки»",
    pulse: false,
  },
};

export function DockerStatusIndicator({ status }: { status: DockerStatus }) {
  const state = STATES[status];

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="status"
          aria-label={state.label}
          className={cn(
            "flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-medium",
            state.text
          )}
        >
          <span className="relative flex size-2">
            {state.pulse && (
              <span
                className={cn(
                  "absolute inline-flex size-full animate-ping rounded-full opacity-75",
                  state.dot
                )}
              />
            )}
            <span
              className={cn("relative inline-flex size-2 rounded-full", state.dot)}
            />
          </span>
          <ContainerIcon className="size-3.5 sm:hidden" />
          <span className="hidden sm:inline">{state.label}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom">{state.hint}</TooltipContent>
    </Tooltip>
  );
}
