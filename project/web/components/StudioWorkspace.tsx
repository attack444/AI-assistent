"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CodeEditor } from "@/components/CodeEditor";
import {
  bootstrapLearnLesson,
  checkLearnLesson,
  fetchLearnCourses,
  fetchLearnLesson,
  isLessonComplete,
  loadStudioSites,
  markLessonComplete,
  publicLogin,
  publicLogout,
  publicMe,
  publicRegister,
  githubConnect,
  githubDisconnect,
  githubStatus,
  githubRepos,
  readPublicFile,
  saveStudioSites,
  streamPublicChat,
  streamStudioAgent,
  writePublicFile,
  listPublicFiles,
  type LearnCourse,
  type LearnLesson,
  type PublicUser,
  type StudioSite,
  type GitHubStatus,
  type GitHubRepo,
} from "@/lib/studio-api";

type ChatMsg = {
  role: "user" | "assistant";
  content: string;
  tools?: string[];
};

function planHasAgent(plan?: string) {
  return plan === "pro" || plan === "owner";
}

type TreeNode = {
  name: string;
  path: string;
  isFile: boolean;
  children: TreeNode[];
};

/** Собирает дерево папок/файлов из плоского списка путей с бэкенда. */
function buildFileTree(files: { path: string; size: number }[]): TreeNode[] {
  const root: TreeNode[] = [];
  for (const f of files) {
    const parts = f.path.split("/").filter(Boolean);
    let level = root;
    let acc = "";
    parts.forEach((part, i) => {
      acc = acc ? `${acc}/${part}` : part;
      const isFile = i === parts.length - 1;
      let node = level.find((n) => n.name === part && n.isFile === isFile);
      if (!node) {
        node = { name: part, path: acc, isFile, children: [] };
        level.push(node);
      }
      level = node.children;
    });
  }
  const sortRec = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => (a.isFile === b.isFile ? a.name.localeCompare(b.name) : a.isFile ? 1 : -1));
    nodes.forEach((n) => sortRec(n.children));
  };
  sortRec(root);
  return root;
}

function FileTreeView({
  nodes,
  activePath,
  onOpenFile,
  depth = 0,
}: {
  nodes: TreeNode[];
  activePath: string;
  onOpenFile: (path: string) => void;
  depth?: number;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  return (
    <ul className="studio-file-tree" style={{ paddingLeft: depth ? 12 : 0 }}>
      {nodes.map((n) =>
        n.isFile ? (
          <li key={n.path}>
            <button
              type="button"
              className={n.path === activePath ? "active" : ""}
              onClick={() => onOpenFile(n.path)}
              title={n.path}
            >
              📄 {n.name}
            </button>
          </li>
        ) : (
          <li key={n.path}>
            <button
              type="button"
              className="studio-tree-folder"
              onClick={() => setCollapsed((c) => ({ ...c, [n.path]: !c[n.path] }))}
            >
              {collapsed[n.path] ? "📁" : "📂"} {n.name}
            </button>
            {!collapsed[n.path] && (
              <FileTreeView nodes={n.children} activePath={activePath} onOpenFile={onOpenFile} depth={depth + 1} />
            )}
          </li>
        ),
      )}
    </ul>
  );
}

export function StudioWorkspace() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [authError, setAuthError] = useState("");

  const [sites, setSites] = useState<StudioSite[]>([]);
  const [active, setActive] = useState<StudioSite | null>(null);
  const [files, setFiles] = useState<{ path: string; size: number }[]>([]);
  const [currentPath, setCurrentPath] = useState("");
  const [content, setContent] = useState("");
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState("");

  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);

  const [newSiteName, setNewSiteName] = useState("");
  const [newSiteToken, setNewSiteToken] = useState("");

  const [gh, setGh] = useState<GitHubStatus | null>(null);
  const [ghToken, setGhToken] = useState("");
  const [ghBusy, setGhBusy] = useState(false);
  const [ghRepos, setGhRepos] = useState<GitHubRepo[]>([]);
  const [ghReposError, setGhReposError] = useState("");
  const [agentMode, setAgentMode] = useState(true);

  const [courses, setCourses] = useState<LearnCourse[]>([]);
  const [activeLesson, setActiveLesson] = useState<LearnLesson | null>(null);
  const [learnBusy, setLearnBusy] = useState(false);
  const [checkResults, setCheckResults] = useState<{ ok: boolean; message: string }[]>([]);
  const [progressTick, setProgressTick] = useState(0);

  const agentAvailable = planHasAgent(user?.plan) && Boolean(active?.token);
  const lessonHint = activeLesson
    ? `${activeLesson.course.title} / ${activeLesson.title}`
    : "";

  useEffect(() => {
    setSites(loadStudioSites());
    publicMe().then((u) => {
      setUser(u);
      if (u) {
        githubStatus().then((status) => {
          setGh(status);
          if (status.connected) {
            githubRepos()
            .then((r) => (r.ok ? setGhRepos(r.repos) : setGhReposError(r.error || "Не удалось получить список репозиториев")))
            .catch(() => setGhReposError("Не удалось получить список репозиториев"));
          }
        }).catch(() => setGh({ connected: false }));
      }
    }).catch(() => setUser(null));
    void fetchLearnCourses()
      .then((data) => setCourses(data.courses || []))
      .catch(() => setCourses([]));
  }, []);

  const openLesson = useCallback(async (courseSlug: string, lessonSlug: string) => {
    setLearnBusy(true);
    setCheckResults([]);
    try {
      const data = await fetchLearnLesson(courseSlug, lessonSlug);
      setActiveLesson(data.lesson);
      setStatus("");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Не удалось загрузить урок");
    } finally {
      setLearnBusy(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const course = sp.get("course");
    const lesson = sp.get("lesson");
    if (course && lesson) {
      void openLesson(course, lesson);
    }
  }, [openLesson]);

  const refreshFiles = useCallback(async (site: StudioSite) => {
    const data = await listPublicFiles(site.name, site.token);
    setFiles(data.files || []);
  }, []);

  const openFile = useCallback(
    async (path: string) => {
      if (!active) return;
      const data = await readPublicFile(active.name, active.token, path);
      setCurrentPath(data.path);
      setContent(data.content);
      setDirty(false);
    },
    [active],
  );

  const saveFile = useCallback(async () => {
    if (!active || !currentPath) return;
    await writePublicFile(active.name, active.token, currentPath, content);
    setDirty(false);
    setStatus("Сохранено");
    await refreshFiles(active);
  }, [active, content, currentPath, refreshFiles]);

  const selectSite = useCallback(
    async (site: StudioSite) => {
      setActive(site);
      setCurrentPath("");
      setContent("");
      setMessages([]);
      await refreshFiles(site);
    },
    [refreshFiles],
  );

  const addSite = () => {
    if (!newSiteName.trim() || !newSiteToken.trim()) return;
    const site: StudioSite = {
      name: newSiteName.trim(),
      token: newSiteToken.trim(),
      url: `/sites/${newSiteName.trim()}/`,
    };
    const next = [site, ...sites.filter((s) => s.name !== site.name)];
    setSites(next);
    saveStudioSites(next);
    setNewSiteName("");
    setNewSiteToken("");
    void selectSite(site);
  };

  const loadLessonTemplate = async () => {
    if (!active || !activeLesson) {
      setStatus("Выбери проект и урок");
      return;
    }
    setLearnBusy(true);
    try {
      const data = await bootstrapLearnLesson(
        activeLesson.course.slug,
        activeLesson.slug,
        active,
      );
      setStatus(`Шаблон загружен: ${data.written.join(", ")}`);
      await refreshFiles(active);
      if (data.written[0]) await openFile(data.written[0]);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Ошибка загрузки шаблона");
    } finally {
      setLearnBusy(false);
    }
  };

  const runLessonCheck = async () => {
    if (!active || !activeLesson) {
      setStatus("Выбери проект и урок");
      return;
    }
    setLearnBusy(true);
    setCheckResults([]);
    try {
      const data = await checkLearnLesson(
        activeLesson.course.slug,
        activeLesson.slug,
        active,
      );
      setCheckResults(data.results || []);
      if (data.passed) {
        markLessonComplete(activeLesson.course.slug, activeLesson.slug);
        setProgressTick((n) => n + 1);
        setStatus("Задание выполнено!");
      } else {
        setStatus("Есть ошибки — смотри список проверок");
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Ошибка проверки");
    } finally {
      setLearnBusy(false);
    }
  };

  const onAuth = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError("");
    try {
      const data =
        authMode === "register"
          ? await publicRegister(email, password, name)
          : await publicLogin(email, password);
      setUser(data.user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Ошибка входа");
    }
  };

  const sendChat = async () => {
    const text = chatInput.trim();
    if (!text || chatBusy) return;
    setChatInput("");
    const history = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((m) => [...m, { role: "user", content: text }]);
    setChatBusy(true);
    let reply = "";
    const toolSteps: string[] = [];
    setMessages((m) => [...m, { role: "assistant", content: "", tools: [] }]);
    try {
      if (agentAvailable && agentMode && active) {
        for await (const ev of streamStudioAgent(text, active, history)) {
          if (ev.type === "text") {
            reply += ev.content;
          } else if (ev.type === "tool_call") {
            toolSteps.push(`→ ${ev.name}`);
          } else if (ev.type === "tool_result") {
            const ok = ev.result?.ok !== false;
            toolSteps.push(`${ok ? "✓" : "✗"} ${ev.name}`);
          } else if (ev.type === "error") {
            reply += (reply ? "\n" : "") + ev.content;
          } else if (ev.type === "done") {
            break;
          }
          setMessages((m) => {
            const copy = [...m];
            copy[copy.length - 1] = {
              role: "assistant",
              content: reply,
              tools: [...toolSteps],
            };
            return copy;
          });
          if (ev.type === "tool_result" && active) {
            void refreshFiles(active);
            if (ev.result?.path) {
              void openFile(ev.result.path);
            }
          }
        }
      } else {
        for await (const chunk of streamPublicChat(text, active?.name || "", lessonHint)) {
          reply += chunk;
          setMessages((m) => {
            const copy = [...m];
            copy[copy.length - 1] = { role: "assistant", content: reply };
            return copy;
          });
        }
      }
    } catch (err) {
      setMessages((m) => {
        const copy = [...m];
        copy[copy.length - 1] = {
          role: "assistant",
          content: err instanceof Error ? err.message : "Ошибка чата",
        };
        return copy;
      });
    } finally {
      setChatBusy(false);
      if (active) void refreshFiles(active);
    }
  };

  if (!user) {
    return (
      <div className="studio-auth card">
        <h1>NeoBrain Studio</h1>
        <p className="muted">Клиентский IDE: проекты, файлы, AI-чат. Локальная модель — без лишних токенов.</p>
        <form onSubmit={onAuth} className="stack">
          {authMode === "register" && (
            <label>
              Имя
              <input value={name} onChange={(e) => setName(e.target.value)} required />
            </label>
          )}
          <label>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label>
            Пароль
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          {authError && <p className="error">{authError}</p>}
          <button type="submit" className="btn primary">
            {authMode === "register" ? "Создать аккаунт" : "Войти"}
          </button>
        </form>
        <button
          type="button"
          className="btn ghost small"
          onClick={() => setAuthMode(authMode === "login" ? "register" : "login")}
        >
          {authMode === "login" ? "Регистрация" : "Уже есть аккаунт"}
        </button>
        <p className="muted tiny">
          <Link href="/">Панель сервера</Link> — только для владельца.
        </p>
      </div>
    );
  }

  return (
    <div className="studio-shell">
      <header className="studio-header">
        <div>
          <strong>Studio</strong>
          <span className="muted"> · {user.email}</span>
          {user.plan && <span className="badge">{user.plan}</span>}
        </div>
        <div className="studio-header-actions">
          {active && (
            <a className="btn ghost small" href={active.url} target="_blank" rel="noreferrer">
              Открыть сайт
            </a>
          )}
          <button
            type="button"
            className="btn ghost small"
            onClick={() => {
              void publicLogout();
              setUser(null);
            }}
          >
            Выйти
          </button>
        </div>
      </header>

      <aside className="studio-sidebar">
        <h3>Проекты</h3>
        <ul className="studio-site-list">
          {sites.map((s) => (
            <li key={s.name}>
              <button
                type="button"
                className={active?.name === s.name ? "active" : ""}
                onClick={() => void selectSite(s)}
              >
                {s.name}
              </button>
            </li>
          ))}
        </ul>
        <div className="studio-add-site stack">
          <input placeholder="Имя (pabc1234)" value={newSiteName} onChange={(e) => setNewSiteName(e.target.value)} />
          <input placeholder="Token с деплоя" value={newSiteToken} onChange={(e) => setNewSiteToken(e.target.value)} />
          <button type="button" className="btn small" onClick={addSite}>
            Добавить
          </button>
        </div>

        <h3>GitHub</h3>
        {gh?.connected ? (
          <div className="stack">
            <p className="tiny muted">
              {gh.login} {gh.token_mask ? `· ${gh.token_mask}` : ""}
            </p>
            <button
              type="button"
              className="btn ghost small"
              disabled={ghBusy}
              onClick={() => {
                setGhBusy(true);
                void githubDisconnect()
                  .then(() => setGh({ connected: false }))
                  .finally(() => setGhBusy(false));
              }}
            >
              Отключить
            </button>
            {ghRepos.length > 0 && (
              <div className="stack">
                <p className="tiny muted">Твои репозитории (для клона/PR в проекте):</p>
                <ul className="tiny">
                  {ghRepos.slice(0, 15).map((r) => (
                    <li key={r.full_name}>
                      <code>{r.full_name}</code>{r.private ? " 🔒" : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {ghReposError && <p className="tiny muted">{ghReposError}</p>}
          </div>
        ) : (
          <div className="stack">
            <input
              placeholder="PAT (repo scope)"
              value={ghToken}
              onChange={(e) => setGhToken(e.target.value)}
              type="password"
              autoComplete="off"
            />
            <button
              type="button"
              className="btn small"
              disabled={ghBusy || !ghToken.trim()}
              onClick={() => {
                setGhBusy(true);
                void githubConnect(ghToken.trim())
                  .then((r) => {
                    setGh(r);
                    setGhToken("");
                    return githubRepos();
                  })
                  .then((r) => setGhRepos(r?.ok ? r.repos : []))
                  .catch((e) => setStatus(e instanceof Error ? e.message : "GitHub ошибка"))
                  .finally(() => setGhBusy(false));
              }}
            >
              Подключить
            </button>
            <p className="tiny muted">Settings → Developer settings → PAT</p>
          </div>
        )}

        <h3>Обучение</h3>
        <ul className="studio-learn-list">
          {courses.map((c) => (
            <li key={c.slug}>
              <span className="studio-learn-course">{c.title}</span>
              <ul>
                {c.lessons.map((l) => {
                  const done = isLessonComplete(c.slug, l.slug);
                  const selected =
                    activeLesson?.slug === l.slug && activeLesson.course.slug === c.slug;
                  return (
                    <li key={`${l.slug}-${progressTick}`}>
                      <button
                        type="button"
                        className={selected ? "active" : ""}
                        onClick={() => void openLesson(c.slug, l.slug)}
                      >
                        {done ? "✓ " : ""}
                        {l.title}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
        {courses.length === 0 && (
          <p className="tiny muted">
            {/* Плоский <a>, не next/link: ведёт на другое приложение (neobrain-web)
                на том же домене — Link добавил бы сюда basePath этой панели. */}
            <a href="/neobrain/learn">Курсы на NeoBrain</a>
          </p>
        )}

        {active && (
          <>
            <h3>Файлы</h3>
            {files.length === 0 ? (
              <p className="hint">Пусто.</p>
            ) : (
              <FileTreeView nodes={buildFileTree(files)} activePath={currentPath} onOpenFile={(p) => void openFile(p)} />
            )}
          </>
        )}
      </aside>

      <main className="studio-editor">
        {activeLesson && (
          <div className="studio-learn-panel card">
            <div className="studio-learn-head">
              <div>
                <strong>{activeLesson.title}</strong>
                <span className="muted tiny"> · {activeLesson.course.title}</span>
                {isLessonComplete(activeLesson.course.slug, activeLesson.slug) && (
                  <span className="badge">готово</span>
                )}
              </div>
              <div className="studio-learn-actions">
                <button
                  type="button"
                  className="btn small"
                  disabled={learnBusy || !active}
                  onClick={() => void loadLessonTemplate()}
                >
                  Загрузить шаблон
                </button>
                <button
                  type="button"
                  className="btn small primary"
                  disabled={learnBusy || !active}
                  onClick={() => void runLessonCheck()}
                >
                  Проверить
                </button>
              </div>
            </div>
            <pre className="studio-lesson-md">{activeLesson.content}</pre>
            {checkResults.length > 0 && (
              <ul className="studio-check-results">
                {checkResults.map((r, i) => (
                  <li key={i} className={r.ok ? "ok" : "fail"}>
                    {r.ok ? "✓" : "✗"} {r.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {currentPath ? (
          <>
            <div className="studio-editor-bar">
              <span className="mono">{currentPath}</span>
              {dirty && <span className="badge warn">изменён</span>}
              <button type="button" className="btn small primary" onClick={() => void saveFile()}>
                Сохранить
              </button>
            </div>
            <CodeEditor
              path={currentPath}
              value={content}
              onChange={(v) => {
                setContent(v);
                setDirty(true);
              }}
              onSave={() => void saveFile()}
            />
          </>
        ) : (
          <div className="studio-empty muted">
            {/* Плоский <a>, не next/link: /sites/ai/ — статический сайт вне этого
                приложения (nginx отдаёт его напрямую), а не маршрут панели. */}
            Выберите проект и файл. Деплой — на <a href="/sites/ai/">витрине AI</a>, token сохраните здесь.
          </div>
        )}
        {status && <p className="muted tiny">{status}</p>}
      </main>

      <section className="studio-chat card">
        <div className="studio-chat-head">
          <h3>AI-наставник</h3>
          {agentAvailable && (
            <label className="studio-agent-toggle">
              <input
                type="checkbox"
                checked={agentMode}
                onChange={(e) => setAgentMode(e.target.checked)}
              />
              Агент Pro
            </label>
          )}
        </div>
        <p className="muted tiny">
          {agentAvailable && agentMode
            ? "Агент правит файлы проекта (DeepSeek + tools). Лимит — по тарифу."
            : "Ollama на сервере — бесплатный чат. Pro: агент с правками."}
        </p>
        <div className="studio-chat-log">
          {messages.map((m, i) => (
            <div key={i} className={`chat-bubble ${m.role}`}>
              {m.tools && m.tools.length > 0 && (
                <div className="studio-tool-steps mono tiny muted">
                  {m.tools.join(" · ")}
                </div>
              )}
              {m.content}
            </div>
          ))}
        </div>
        <div className="studio-chat-input">
          <textarea
            rows={2}
            value={chatInput}
            placeholder="Спроси про код, SEO, деплой…"
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendChat();
              }
            }}
          />
          <button type="button" className="btn primary" disabled={chatBusy} onClick={() => void sendChat()}>
            {chatBusy ? "…" : "Отправить"}
          </button>
        </div>
      </section>
    </div>
  );
}
