import { BASE_PATH } from "./basePath";

const PUBLIC_AUTH_KEY = "studio-auth-token";

export type PublicUser = {
  email: string;
  name?: string;
  plan?: string;
};

export type StudioSite = {
  name: string;
  token: string;
  url: string;
};

const API_BASE = typeof window === "undefined"
  ? process.env.API_INTERNAL_URL || "http://127.0.0.1:8502"
  : `${BASE_PATH}/api`;

function publicHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const token = localStorage.getItem(PUBLIC_AUTH_KEY) || "";
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function publicRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...publicHeaders(),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || res.statusText);
  return data as T;
}

export function getPublicToken(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(PUBLIC_AUTH_KEY) || "";
}

export function setPublicToken(token: string) {
  if (typeof window === "undefined") return;
  if (token) localStorage.setItem(PUBLIC_AUTH_KEY, token);
  else localStorage.removeItem(PUBLIC_AUTH_KEY);
}

export function loadStudioSites(): StudioSite[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem("studio-sites") || "[]") as StudioSite[];
  } catch {
    return [];
  }
}

export function saveStudioSites(sites: StudioSite[]) {
  if (typeof window === "undefined") return;
  localStorage.setItem("studio-sites", JSON.stringify(sites.slice(0, 20)));
}

export async function publicLogin(email: string, password: string) {
  const data = await publicRequest<{ token: string; user: PublicUser }>("/public/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  setPublicToken(data.token);
  return data;
}

export async function publicRegister(email: string, password: string, name: string) {
  const data = await publicRequest<{ token: string; user: PublicUser }>("/public/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password, name }),
  });
  setPublicToken(data.token);
  return data;
}

export async function publicMe(): Promise<PublicUser | null> {
  if (!getPublicToken()) return null;
  try {
    const data = await publicRequest<{ user: PublicUser }>("/public/auth/me");
    return data.user;
  } catch {
    setPublicToken("");
    return null;
  }
}

export async function publicLogout() {
  try {
    await publicRequest("/public/auth/logout", { method: "POST", body: "{}" });
  } catch {
    /* ignore */
  }
  setPublicToken("");
}

export type GitHubStatus = {
  connected: boolean;
  login?: string;
  name?: string;
  avatar_url?: string;
  token_mask?: string;
};

export async function githubStatus(): Promise<GitHubStatus> {
  return publicRequest<GitHubStatus>("/public/github/status");
}

export async function githubConnect(token: string) {
  return publicRequest<GitHubStatus & { ok: boolean }>("/public/github/connect", {
    method: "POST",
    body: JSON.stringify({ token }),
  });
}

export async function githubDisconnect() {
  return publicRequest<{ ok: boolean }>("/public/github/disconnect", {
    method: "POST",
    body: "{}",
  });
}

export type GitHubRepo = {
  name: string;
  full_name: string;
  private: boolean;
  clone_url: string;
  default_branch: string;
  updated_at: string;
  description?: string | null;
};

export async function githubRepos(page = 1): Promise<{ ok: boolean; repos: GitHubRepo[]; error?: string }> {
  return publicRequest(`/public/github/repos?page=${page}`);
}

export async function listPublicFiles(name: string, token: string) {
  return publicRequest<{ files: { path: string; size: number }[] }>("/public/files", {
    method: "POST",
    body: JSON.stringify({ name, token }),
  });
}

export async function readPublicFile(name: string, token: string, path: string) {
  return publicRequest<{ content: string; path: string }>("/public/fs/read", {
    method: "POST",
    body: JSON.stringify({ name, token, path }),
  });
}

export async function writePublicFile(name: string, token: string, path: string, content: string) {
  return publicRequest<{ ok: boolean }>("/public/fs/write", {
    method: "POST",
    body: JSON.stringify({ name, token, path, content }),
  });
}

export type StudioChatEvent =
  | { type: "text"; content: string }
  | { type: "tool_call"; name: string; args?: Record<string, unknown> }
  | { type: "tool_result"; name: string; result?: { ok?: boolean; error?: string; path?: string } }
  | { type: "info"; content: string }
  | { type: "error"; content: string }
  | { type: "done" };

export async function* streamStudioAgent(
  message: string,
  site: StudioSite,
  history: { role: string; content: string }[] = [],
): AsyncGenerator<StudioChatEvent> {
  const res = await fetch(`${API_BASE}/public/studio/agent/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...publicHeaders(),
    },
    body: JSON.stringify({
      message,
      site: site.name,
      token: site.token,
      history,
    }),
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || "Agent error");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      for (const line of part.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        const payload = line.slice(6).trim();
        if (!payload || payload === "[DONE]") return;
        try {
          yield JSON.parse(payload) as StudioChatEvent;
        } catch {
          /* skip */
        }
      }
    }
  }
}

export async function* streamPublicChat(
  message: string,
  site?: string,
  lessonHint?: string,
): AsyncGenerator<string> {
  const res = await fetch(`${API_BASE}/public/chat/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...publicHeaders(),
    },
    body: JSON.stringify({
      message,
      site: site || "",
      lesson_hint: lessonHint || "",
    }),
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || "Chat error");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      for (const line of part.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        const payload = line.slice(6).trim();
        if (payload === "[DONE]") return;
        try {
          const obj = JSON.parse(payload) as { delta?: string; content?: string };
          const chunk = obj.delta ?? obj.content ?? "";
          if (chunk) yield chunk;
        } catch {
          /* skip */
        }
      }
    }
  }
}

export type LearnCourse = {
  slug: string;
  title: string;
  description?: string;
  level?: string;
  lessons: { slug: string; title: string; sortOrder?: number }[];
};

export type LearnLesson = {
  slug: string;
  title: string;
  content: string;
  starterFiles: { path: string; content: string }[];
  checks: unknown[];
  course: { slug: string; title: string };
};

export type LearnCheckResult = {
  ok: boolean;
  passed: boolean;
  results: { ok: boolean; message: string; path?: string; type?: string }[];
};

const LEARN_PROGRESS_KEY = "studio-learn-progress";

export function loadLearnProgress(): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(LEARN_PROGRESS_KEY) || "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

export function markLessonComplete(course: string, lesson: string) {
  if (typeof window === "undefined") return;
  const key = `${course}:${lesson}`;
  const progress = loadLearnProgress();
  progress[key] = true;
  localStorage.setItem(LEARN_PROGRESS_KEY, JSON.stringify(progress));
}

export function isLessonComplete(course: string, lesson: string): boolean {
  return Boolean(loadLearnProgress()[`${course}:${lesson}`]);
}

export async function fetchLearnCourses() {
  return publicRequest<{ ok: boolean; courses: LearnCourse[] }>("/public/learn/courses");
}

export async function fetchLearnLesson(course: string, lesson: string) {
  const q = new URLSearchParams({ course, lesson });
  return publicRequest<{ ok: boolean; lesson: LearnLesson }>(`/public/learn/lesson?${q}`);
}

export async function bootstrapLearnLesson(course: string, lesson: string, site: StudioSite) {
  return publicRequest<{ ok: boolean; written: string[]; count: number }>("/public/learn/bootstrap", {
    method: "POST",
    body: JSON.stringify({
      course,
      lesson,
      name: site.name,
      token: site.token,
    }),
  });
}

export async function checkLearnLesson(course: string, lesson: string, site: StudioSite) {
  return publicRequest<LearnCheckResult>("/public/learn/check", {
    method: "POST",
    body: JSON.stringify({
      course,
      lesson,
      name: site.name,
      token: site.token,
    }),
  });
}
