/** Клиент к Express API NeoBrain (куки SSO + CSRF). */

export type ServerHealth = {
  cpuPercent: number;
  ramFreeGb: number;
  ramTotalGb: number;
  diskUsedPercent: number;
  hostname?: string;
  uptimeSec?: number;
  collectedAt?: string;
};

export type SubscriptionStatus = "active" | "trial" | "expired" | "none";

export type AdminUser = {
  id: string;
  name: string;
  email: string;
  registeredAt: string;
  subscription: SubscriptionStatus;
  product: "neobrain" | "5mb2";
  role?: string;
  balanceRub?: number;
};

export type AuthUser = {
  id: string;
  email: string;
  displayName?: string | null;
  role: string;
  balanceRub?: number;
};

export type DockerStatus = {
  online: boolean;
  dockerSocket?: boolean;
  services?: Record<string, boolean>;
  checkedAt?: string;
};

function getCookie(name: string): string {
  if (typeof document === "undefined") return "";
  return (
    document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${name}=`))
      ?.split("=")
      .slice(1)
      .join("=") || ""
  );
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  const headers = new Headers(options.headers || {});

  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    headers.set("X-CSRF-Token", getCookie("csrf") || "");
  }

  const res = await fetch(path, {
    ...options,
    method,
    headers,
    credentials: "include",
  });

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const msg =
      (data as { error?: string })?.error ||
      `Ошибка API ${res.status}`;
    throw new ApiError(res.status, msg);
  }

  return data as T;
}

export async function fetchMe(): Promise<AuthUser | null> {
  try {
    const data = await apiFetch<{ user: AuthUser | null }>("/api/auth/me");
    return data.user ?? null;
  } catch {
    return null;
  }
}

type ResourcesResponse = {
  cpu?: { approxPercent?: number };
  memory?: { totalGb?: number; freeGb?: number; usedPercent?: number };
  disk?: { usedPercent?: number };
};

/** Нормализует ответ старого /api/admin/resources к ServerHealth. */
function resourcesToHealth(r: ResourcesResponse): ServerHealth {
  const ramTotalGb = r.memory?.totalGb ?? 0;
  const ramFreeGb =
    r.memory?.freeGb ??
    (ramTotalGb && r.memory?.usedPercent != null
      ? Math.round(ramTotalGb * (1 - r.memory.usedPercent / 100) * 10) / 10
      : 0);
  return {
    cpuPercent: r.cpu?.approxPercent ?? 0,
    ramFreeGb,
    ramTotalGb,
    diskUsedPercent: r.disk?.usedPercent ?? 0,
  };
}

export async function fetchHealth(): Promise<ServerHealth> {
  // Новый эндпоинт (main) → fallback на существующий серверный /resources.
  try {
    return await apiFetch<ServerHealth>("/api/admin/health");
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      const r = await apiFetch<ResourcesResponse>("/api/admin/resources");
      return resourcesToHealth(r);
    }
    throw err;
  }
}

export async function fetchAdminUsers(limit = 20): Promise<AdminUser[]> {
  const data = await apiFetch<{ users: AdminUser[] }>(
    `/api/admin/users?limit=${limit}`
  );
  return data.users;
}

export async function fetchDockerStatus(): Promise<DockerStatus> {
  // Сначала IDE-эндпоинт (любой авторизованный), затем admin.
  try {
    return await apiFetch<DockerStatus>("/api/ide/status");
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      return apiFetch<DockerStatus>("/api/admin/docker");
    }
    throw err;
  }
}

export type Project = {
  id: string;
  name: string;
  repoUrl?: string | null;
  domain?: string | null;
  createdAt: string;
};

export async function fetchProjects(): Promise<Project[]> {
  const data = await apiFetch<{ projects: Project[] }>("/api/projects");
  return data.projects;
}

export async function createProject(name: string): Promise<Project> {
  const data = await apiFetch<{ ok: boolean; project: Project }>("/api/projects", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  return data.project;
}

export type ProjectFileNode = {
  id: string;
  name: string;
  type: "file" | "folder";
  children?: ProjectFileNode[];
};

export async function fetchProjectFiles(
  projectId: string
): Promise<{ tree: ProjectFileNode[]; empty: boolean; name: string }> {
  return apiFetch(`/api/projects/${projectId}/files`);
}

export async function fetchProjectFile(
  projectId: string,
  path: string
): Promise<{ path: string; content: string }> {
  return apiFetch(
    `/api/projects/${projectId}/file?path=${encodeURIComponent(path)}`
  );
}

export async function saveProjectFile(
  projectId: string,
  path: string,
  content: string
): Promise<{ ok: boolean; path: string; bytes: number }> {
  return apiFetch(`/api/projects/${projectId}/file`, {
    method: "PUT",
    body: JSON.stringify({ path, content }),
  });
}

export type DeployTask = {
  id: string;
  state: string;
  progress?: number;
  result?: {
    deployed?: boolean;
    error?: string;
    note?: string;
    sync?: { action: string; dir: string };
  } | null;
  failedReason?: string | null;
};

export async function deployProject(projectId: string): Promise<{
  ok: boolean;
  task_id: string;
  queue: string;
}> {
  return apiFetch(`/api/projects/${projectId}/deploy`, { method: "POST" });
}

export async function fetchTaskStatus(
  queue: string,
  taskId: string
): Promise<DeployTask> {
  return apiFetch(`/api/tasks/${queue}/${taskId}`);
}

export async function runAgent(instruction: string): Promise<{
  content?: string;
  text?: string;
  output?: string;
  cached?: boolean;
  model?: string;
  error?: string;
}> {
  return apiFetch("/api/agent/run", {
    method: "POST",
    body: JSON.stringify({ instruction }),
  });
}
