export type SubscriptionStatus = "active" | "trial" | "past_due" | "cancelled";

export type RecentUser = {
  id: string;
  name: string;
  email: string;
  site: "neobrain" | "5mb2";
  plan: string;
  status: SubscriptionStatus;
  registeredAt: string;
};

export const subscriptionStatusMeta: Record<
  SubscriptionStatus,
  { label: string; className: string }
> = {
  active: {
    label: "Активна",
    className:
      "bg-success/10 text-success border-success/20 dark:bg-success/15",
  },
  trial: {
    label: "Триал",
    className:
      "bg-chart-2/10 text-chart-2 border-chart-2/20 dark:bg-chart-2/15",
  },
  past_due: {
    label: "Просрочена",
    className:
      "bg-warning/10 text-warning border-warning/20 dark:bg-warning/15",
  },
  cancelled: {
    label: "Отменена",
    className:
      "bg-destructive/10 text-destructive border-destructive/20 dark:bg-destructive/15",
  },
};

export const recentUsers: RecentUser[] = [
  {
    id: "usr_9f21",
    name: "Мария Соколова",
    email: "m.sokolova@example.com",
    site: "neobrain",
    plan: "Pro",
    status: "active",
    registeredAt: "2026-08-11T14:32:00Z",
  },
  {
    id: "usr_4a02",
    name: "Игорь Плотников",
    email: "igor.plotnikov@example.com",
    site: "5mb2",
    plan: "Игрок+",
    status: "trial",
    registeredAt: "2026-08-11T09:05:00Z",
  },
  {
    id: "usr_7c88",
    name: "Алина Дорофеева",
    email: "alina.d@example.com",
    site: "neobrain",
    plan: "Starter",
    status: "past_due",
    registeredAt: "2026-08-10T21:47:00Z",
  },
  {
    id: "usr_2e15",
    name: "Тимур Байков",
    email: "t.baikov@example.com",
    site: "neobrain",
    plan: "Free",
    status: "active",
    registeredAt: "2026-08-10T16:12:00Z",
  },
  {
    id: "usr_6b40",
    name: "Ксения Волкова",
    email: "kseniya.volkova@example.com",
    site: "5mb2",
    plan: "Игрок+",
    status: "cancelled",
    registeredAt: "2026-08-09T11:58:00Z",
  },
  {
    id: "usr_1d77",
    name: "Роман Кузьмин",
    email: "roman.kuzmin@example.com",
    site: "neobrain",
    plan: "Pro",
    status: "active",
    registeredAt: "2026-08-09T08:21:00Z",
  },
];

export type ServerHealthMetric = {
  id: string;
  label: string;
  value: number;
  hint: string;
  tone: "default" | "warning" | "destructive";
};

export const serverHealthMetrics: ServerHealthMetric[] = [
  { id: "cpu", label: "Загрузка CPU", value: 42, hint: "4 ядра · средняя за 5 мин", tone: "default" },
  { id: "ram", label: "Свободно RAM", value: 63, hint: "10.1 из 16 Гб доступно", tone: "default" },
  { id: "disk", label: "Место на диске", value: 81, hint: "162 из 200 Гб занято", tone: "warning" },
];

export type GameRelease = {
  id: string;
  title: string;
  type: "Анонс" | "Релиз" | "Патч";
  publishedAt: string;
  published: boolean;
};

export const gameReleases: GameRelease[] = [
  { id: "rel_1", title: "Sunduk Quest 2.4 — новые уровни", type: "Патч", publishedAt: "2026-08-11T10:00:00Z", published: true },
  { id: "rel_2", title: "Анонс: Neon Drift Racer", type: "Анонс", publishedAt: "2026-08-09T18:30:00Z", published: true },
  { id: "rel_3", title: "Fun Arcade — релиз мультиплеера", type: "Релиз", publishedAt: "2026-08-07T12:00:00Z", published: false },
];

export type AiLogEntry = {
  id: string;
  task: string;
  model: string;
  status: "success" | "error";
  tokens: number;
  costRub: number;
  createdAt: string;
};

export const aiLogs: AiLogEntry[] = [
  { id: "log_1", task: "seo-audit", model: "DeepSeek", status: "success", tokens: 1820, costRub: 4.2, createdAt: "2026-08-12T07:50:00Z" },
  { id: "log_2", task: "agent-diff", model: "Claude", status: "success", tokens: 5210, costRub: 38.6, createdAt: "2026-08-12T07:20:00Z" },
  { id: "log_3", task: "meta-gen", model: "DeepSeek", status: "error", tokens: 320, costRub: 0.8, createdAt: "2026-08-12T06:55:00Z" },
  { id: "log_4", task: "agent-diff", model: "Claude", status: "success", tokens: 4310, costRub: 31.4, createdAt: "2026-08-12T06:10:00Z" },
];

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < 1) return "только что";
  if (diffMin < 60) return `${diffMin} мин назад`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `${diffHours} ч назад`;
  const diffDays = Math.round(diffHours / 24);
  return `${diffDays} дн назад`;
}
