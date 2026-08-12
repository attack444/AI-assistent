"use client";

import type { ComponentProps, ReactNode } from "react";
import { Loader2Icon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ActionButtonProps extends ComponentProps<typeof Button> {
  isPending?: boolean;
  /** Replaces the label while the action runs, e.g. "Публикуем…". */
  pendingLabel?: ReactNode;
}

/**
 * A submit-style button that cannot be fired twice: while `isPending` it is
 * disabled (so clicks are ignored outright) and shows a spinner in place of its
 * leading icon.
 */
export function ActionButton({
  isPending = false,
  pendingLabel,
  disabled,
  children,
  className,
  ...props
}: ActionButtonProps) {
  return (
    <Button
      {...props}
      disabled={disabled || isPending}
      aria-busy={isPending}
      data-pending={isPending || undefined}
      className={cn("relative", className)}
    >
      {isPending ? (
        <>
          <Loader2Icon className="animate-spin" />
          {pendingLabel ?? children}
        </>
      ) : (
        children
      )}
    </Button>
  );
}
