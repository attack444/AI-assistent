"use client";

import Link from "next/link";
import { BrainIcon, ExternalLinkIcon, LayoutDashboardIcon, RocketIcon } from "lucide-react";

import { ActionButton } from "@/components/action-button";
import { DockerStatusIndicator } from "@/components/ide/docker-status";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import type { DockerStatus } from "@/lib/types";

interface IdeNavbarProps {
  status: DockerStatus;
  previewUrl: string | null;
  isDeploying: boolean;
  onDeploy: () => void;
}

export function IdeNavbar({
  status,
  previewUrl,
  isDeploying,
  onDeploy,
}: IdeNavbarProps) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background px-3 sm:px-4">
      <Link
        href="/"
        className="flex shrink-0 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="grid size-8 place-items-center rounded-lg bg-brand-gradient text-white">
          <BrainIcon className="size-4.5" />
        </span>
        <span className="hidden min-w-0 flex-col leading-tight sm:flex">
          <span className="truncate text-sm font-semibold tracking-tight">
            neobrain.site
          </span>
          <span className="truncate text-[11px] text-muted-foreground">
            ИИ-среда разработки
          </span>
        </span>
      </Link>

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        <DockerStatusIndicator status={status} />

        {previewUrl && status === "running" && (
          <Button asChild variant="ghost" size="icon-sm" className="hidden sm:flex">
            <a
              href={previewUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="Открыть превью в новой вкладке"
            >
              <ExternalLinkIcon />
            </a>
          </Button>
        )}

        <ActionButton
          size="sm"
          isPending={isDeploying}
          pendingLabel="Разворачиваем…"
          onClick={onDeploy}
        >
          <RocketIcon data-icon="inline-start" />
          <span className="hidden md:inline">Развернуть сайт для проверки</span>
          <span className="md:hidden">Развернуть</span>
        </ActionButton>

        <Button asChild variant="ghost" size="icon-sm" aria-label="Хостинг-админка">
          <Link href="/admin">
            <LayoutDashboardIcon />
          </Link>
        </Button>

        <ThemeToggle />
      </div>
    </header>
  );
}
