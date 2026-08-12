import type {
  HealthLevel,
  LogLevel,
  ReleaseKind,
  ReleaseState,
  SubscriptionPlan,
  SubscriptionStatus,
} from "@/lib/types";

export const PLAN_LABELS: Record<SubscriptionPlan, string> = {
  free: "Free",
  starter: "Starter",
  pro: "Pro",
  enterprise: "Enterprise",
};

interface Tone {
  label: string;
  /** Tailwind classes applied to a Badge with `variant="outline"`. */
  className: string;
}

export const SUBSCRIPTION_TONES: Record<SubscriptionStatus, Tone> = {
  active: {
    label: "Активна",
    className: "border-success/30 bg-success/10 text-success",
  },
  trial: {
    label: "Пробный период",
    className: "border-primary/30 bg-primary/10 text-primary",
  },
  past_due: {
    label: "Просрочена",
    className: "border-warning/30 bg-warning/10 text-warning",
  },
  canceled: {
    label: "Отменена",
    className: "border-border bg-muted text-muted-foreground",
  },
};

export const HEALTH_TONES: Record<HealthLevel, Tone> = {
  ok: {
    label: "Норма",
    className: "border-success/30 bg-success/10 text-success",
  },
  warn: {
    label: "Нагрузка",
    className: "border-warning/30 bg-warning/10 text-warning",
  },
  crit: {
    label: "Критично",
    className: "border-destructive/30 bg-destructive/10 text-destructive",
  },
};

/** Progress-bar fill per health level; overrides the default `bg-primary`. */
export const HEALTH_BAR: Record<HealthLevel, string> = {
  ok: "[&>[data-slot=progress-indicator]]:bg-primary",
  warn: "[&>[data-slot=progress-indicator]]:bg-warning",
  crit: "[&>[data-slot=progress-indicator]]:bg-destructive",
};

export const LOG_TONES: Record<LogLevel, Tone> = {
  info: {
    label: "info",
    className: "border-border bg-muted text-muted-foreground",
  },
  warn: {
    label: "warn",
    className: "border-warning/30 bg-warning/10 text-warning",
  },
  error: {
    label: "error",
    className: "border-destructive/30 bg-destructive/10 text-destructive",
  },
};

export const RELEASE_KIND_TONES: Record<ReleaseKind, Tone> = {
  announce: {
    label: "Анонс",
    className: "border-warning/30 bg-warning/10 text-warning",
  },
  release: {
    label: "Релиз",
    className: "border-success/30 bg-success/10 text-success",
  },
  patch: {
    label: "Патч",
    className: "border-sky-500/30 bg-sky-500/10 text-sky-500",
  },
  news: {
    label: "Новость",
    className: "border-primary/30 bg-primary/10 text-primary",
  },
};

export const RELEASE_STATE_TONES: Record<ReleaseState, Tone> = {
  draft: {
    label: "Черновик",
    className: "border-border bg-muted text-muted-foreground",
  },
  published: {
    label: "Опубликовано",
    className: "border-success/30 bg-success/10 text-success",
  },
};
