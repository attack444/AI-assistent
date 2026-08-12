export type SubscriptionPlan = "free" | "starter" | "pro" | "enterprise";

export type SubscriptionStatus =
  | "active"
  | "trial"
  | "past_due"
  | "canceled";

export interface User {
  id: string;
  name: string;
  email: string;
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  registeredAt: string;
  tokensSpent: number;
  projects: number;
}

export type HealthLevel = "ok" | "warn" | "crit";

export interface HealthMetric {
  id: "cpu" | "ram" | "disk";
  label: string;
  /** 0–100, always what the progress bar renders. */
  percent: number;
  /** Human readable primary read-out, e.g. "12.4 / 32 ГБ". */
  display: string;
  hint: string;
  level: HealthLevel;
  /** Last 24 sampled values, used for the sparkline. */
  history: number[];
}

export interface ServerHealth {
  host: string;
  uptimeHours: number;
  collectedAt: string;
  metrics: HealthMetric[];
}

export type ReleaseKind = "announce" | "release" | "patch" | "news";
export type ReleaseState = "draft" | "published";

export interface GameRelease {
  id: string;
  title: string;
  game: string;
  version: string;
  kind: ReleaseKind;
  state: ReleaseState;
  updatedAt: string;
  views: number;
}

export type LogLevel = "info" | "warn" | "error";

export interface AiLogEntry {
  id: string;
  createdAt: string;
  model: string;
  action: string;
  user: string;
  level: LogLevel;
  tokens: number;
  costRub: number;
  latencyMs: number;
}

export interface FileNode {
  name: string;
  path: string;
  type: "file" | "dir";
  language?: string;
  children?: FileNode[];
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export type DockerStatus = "running" | "stopped" | "starting";
