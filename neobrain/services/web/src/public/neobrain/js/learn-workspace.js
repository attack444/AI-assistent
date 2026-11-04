// NeoBrain Learn — редактор урока, проверка заданий и ИИ-наставник.
(function () {
  const dataEl = document.getElementById("lessonData");
  if (!dataEl) return;

  let lesson;
  try {
    lesson = JSON.parse(dataEl.textContent || "{}");
  } catch {
    return;
  }

  const PROGRESS_KEY = "nb-learn-passed";
  const GUEST_KEY = "nb-learn-guest";
  const XP_PER_LESSON = 10;
  const MAX_STREAK_BONUS = 7;
  const files = {};
  let activePath = "";
  let mentorHistory = [];

  const contentEl = document.getElementById("lessonContent");
  const tabsEl = document.getElementById("fileTabs");
  const editor = document.getElementById("fileEditor");
  const previewWrap = document.getElementById("previewWrap");
  const preview = document.getElementById("htmlPreview");
  const checkBtn = document.getElementById("checkBtn");
  const checkResults = document.getElementById("checkResults");
  const mentorMessages = document.getElementById("mentorMessages");
  const mentorTyping = document.getElementById("mentorTyping");
  const mentorForm = document.getElementById("mentorForm");
  const mentorInput = document.getElementById("mentorInput");
  const xpToast = document.getElementById("xpToast");
  const mentorQuick = document.getElementById("mentorQuick");
  const projectComfort = document.getElementById("projectComfort");
  const mentorWelcome = document.getElementById("mentorWelcome");

  function todayKey() {
    return new Date().toISOString().slice(0, 10);
  }

  function yesterdayKey() {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toISOString().slice(0, 10);
  }

  function loadGuestGamification() {
    try {
      return JSON.parse(localStorage.getItem(GUEST_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function saveGuestGamification(patch) {
    const data = { ...loadGuestGamification(), ...patch };
    localStorage.setItem(GUEST_KEY, JSON.stringify(data));
    return data;
  }

  function recordGuestVisit() {
    const data = loadGuestGamification();
    const today = todayKey();
    let streak = data.streak || 0;
    if (data.lastActiveDay === today) streak = data.streak || 1;
    else if (data.lastActiveDay === yesterdayKey()) streak = (data.streak || 0) + 1;
    else streak = 1;
    saveGuestGamification({
      streak,
      lastActiveDay: today,
      lastCourseSlug: lesson.course.slug,
      lastLessonSlug: lesson.slug,
    });
  }

  function awardGuestXp() {
    const data = loadGuestGamification();
    const today = todayKey();
    let streak = data.streak || 1;
    if (data.lastActiveDay !== today) {
      if (data.lastActiveDay === yesterdayKey()) streak = (data.streak || 0) + 1;
      else streak = 1;
    }
    const xpEarned = XP_PER_LESSON + Math.min(streak, MAX_STREAK_BONUS);
    const xp = (data.xp || 0) + xpEarned;
    saveGuestGamification({ xp, streak, lastActiveDay: today });
    return { xpEarned, xp, streak, level: Math.floor(xp / 50) + 1 };
  }

  function showXpToast(info) {
    if (!xpToast || !info?.xpEarned) return;
    xpToast.textContent = `+${info.xpEarned} XP! Всего ${info.xp} · ур. ${info.level}${info.streak ? ` · 🔥 ${info.streak}` : ""}`;
    xpToast.hidden = false;
    setTimeout(() => { xpToast.hidden = true; }, 5000);
  }

  function loadGuestProgress() {
    try {
      return JSON.parse(localStorage.getItem(PROGRESS_KEY) || "[]");
    } catch {
      return [];
    }
  }

  function saveGuestProgress(lessonId) {
    const ids = loadGuestProgress();
    if (!ids.includes(lessonId)) {
      ids.push(lessonId);
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(ids));
    }
  }

  function simpleMarkdown(text) {
    let html = escapeHtml(text || "");
    html = html.replace(/^### (.+)$/gm, "<h3>$1</h3>");
    html = html.replace(/^## (.+)$/gm, "<h2>$1</h2>");
    html = html.replace(/^# (.+)$/gm, "<h1>$1</h1>");
    html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
    html = html.replace(/^\d+\.\s(.+)$/gm, "<li>$1</li>");
    html = html.replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ol>${m}</ol>`);
    html = html.replace(/\n\n/g, "</p><p>");
    html = `<p>${html}</p>`;
    return html;
  }

  function initFiles() {
    const starters = lesson.starterFiles || [];
    if (!starters.length) {
      files["main.txt"] = "";
      activePath = "main.txt";
      return;
    }
    for (const f of starters) {
      files[f.path] = f.content || "";
    }
    activePath = starters[0].path;
  }

  function renderTabs() {
    tabsEl.innerHTML = "";
    for (const path of Object.keys(files)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "learn-tab" + (path === activePath ? " active" : "");
      btn.textContent = path;
      btn.addEventListener("click", () => selectFile(path));
      tabsEl.appendChild(btn);
    }
  }

  function selectFile(path) {
    if (activePath && editor) files[activePath] = editor.value;
    activePath = path;
    editor.value = files[path] || "";
    renderTabs();
    updatePreview();
  }

  function filesPayload() {
    if (editor && activePath) files[activePath] = editor.value;
    return Object.keys(files).map((path) => ({ path, content: files[path] }));
  }

  function hasHtmlPreview() {
    return "index.html" in files || Object.keys(files).some((p) => p.endsWith(".html"));
  }

  function updatePreview() {
    if (!preview || !previewWrap) return;
    const htmlPath = "index.html" in files ? "index.html" : Object.keys(files).find((p) => p.endsWith(".html"));
    if (!htmlPath) {
      previewWrap.hidden = true;
      return;
    }
    previewWrap.hidden = false;
    let html = files[htmlPath] || "";
    // Inline linked css/js from workspace for preview
    for (const [path, content] of Object.entries(files)) {
      if (path.endsWith(".css")) {
        const re = new RegExp(`<link[^>]+href=["']${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`, "i");
        if (re.test(html)) {
          html = html.replace(re, `<style>${content}</style>`);
        }
      }
      if (path.endsWith(".js")) {
        const re = new RegExp(`<script[^>]+src=["']${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`, "i");
        if (re.test(html)) {
          html = html.replace(re, `<script>${content}</script>`);
        }
      }
    }
    preview.srcdoc = html;
  }

  function showCheckResults(results, passed) {
    checkResults.hidden = false;
    checkResults.innerHTML = results
      .map((r) => {
        const cls = r.ok ? "ok" : "fail";
        const icon = r.ok ? "✓" : "✗";
        return `<div class="learn-check-item ${cls}">${icon} ${escapeHtml(r.message)}</div>`;
      })
      .join("");
    if (passed) {
      checkResults.innerHTML += `<p class="learn-check-item ok"><strong>Задание выполнено! Можно перейти к следующему уроку.</strong></p>`;
    }
  }

  function addMentorMsg(who, text) {
    const div = document.createElement("div");
    div.className = `learn-mentor-msg ${who}`;
    div.textContent = text;
    mentorMessages.appendChild(div);
    mentorMessages.scrollTop = mentorMessages.scrollHeight;
  }

  async function runCheck() {
    checkBtn.disabled = true;
    checkBtn.textContent = "Проверяю…";
    checkResults.hidden = true;
    try {
      const res = await nbFetch("/api/learn/check", {
        method: "POST",
        body: JSON.stringify({
          courseSlug: lesson.course.slug,
          lessonSlug: lesson.slug,
          files: filesPayload(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showCheckResults([{ ok: false, message: data.error || "Ошибка проверки" }], false);
        return;
      }
      showCheckResults(data.results || [], data.passed);
      if (data.passed) {
        if (window.__learnUser) {
          window.__learnPassed = true;
          if (data.gamification?.xpEarned) showXpToast(data.gamification);
        } else {
          if (!loadGuestProgress().includes(lesson.id)) {
            saveGuestProgress(lesson.id);
            showXpToast(awardGuestXp());
          }
        }
      }
    } catch (e) {
      showCheckResults([{ ok: false, message: "Не удалось связаться с сервером" }], false);
    } finally {
      checkBtn.disabled = false;
      checkBtn.textContent = "Проверить";
    }
  }

  async function askMentor(message) {
    mentorTyping.hidden = false;
    mentorInput.disabled = true;
    addMentorMsg("user", message);
    mentorHistory.push({ role: "user", content: message });

    let lastResults = [];
    try {
      const items = checkResults.querySelectorAll(".learn-check-item");
      lastResults = Array.from(items).map((el) => ({
        ok: el.classList.contains("ok"),
        message: el.textContent.replace(/^[✓✗]\s*/, "").trim(),
      }));
    } catch (_) {}

    try {
      const res = await nbFetch("/api/learn/mentor", {
        method: "POST",
        body: JSON.stringify({
          courseSlug: lesson.course.slug,
          lessonSlug: lesson.slug,
          message,
          files: filesPayload(),
          checkResults: lastResults.length ? lastResults : undefined,
          history: mentorHistory.slice(-10),
        }),
      });
      const data = await res.json();
      const reply = data.response || data.error || "Не получилось получить ответ.";
      addMentorMsg("ai", reply);
      mentorHistory.push({ role: "assistant", content: reply });
    } catch (e) {
      addMentorMsg("ai", "Сейчас не могу ответить — попробуйте ещё раз.");
    } finally {
      mentorTyping.hidden = true;
      mentorInput.disabled = false;
      mentorInput.focus();
    }
  }

  initFiles();
  // SSR: если контент уже отрендерен сервером (Google увидит его) — не затираем.
  // Иначе (старые страницы / API-загрузка) — рендерим клиентски.
  if (contentEl && !contentEl.innerHTML.trim()) {
    contentEl.innerHTML = simpleMarkdown(lesson.content);
  }

  if (lesson.isProject || lesson.isProduction) {
    projectComfort?.removeAttribute("hidden");
    mentorQuick?.removeAttribute("hidden");
    if (mentorWelcome) {
      mentorWelcome.textContent = lesson.isProduction
        ? "Шаг к приложению в сторах: Capacitor (веб→натив), Expo/RN или экспорт проекта ZIP/Git. Спросите про cap sync, eas build или portfolio — объясню по шагам."
        : "Это шаг реального проекта — вы уже знаете базу, здесь применяем её. Спросите «с чего начать» или «почему так» — объясню простыми словами, без готового решения.";
    }
    document.querySelectorAll(".learn-quick-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const q = btn.getAttribute("data-mentor-q");
        if (q) askMentor(q);
      });
    });
  }

  renderTabs();
  if (editor) {
    editor.value = files[activePath] || "";
    editor.addEventListener("input", () => {
      files[activePath] = editor.value;
      updatePreview();
    });
  }
  updatePreview();

  if (!window.__learnUser) recordGuestVisit();

  if (window.__learnPassed || (!window.__learnUser && loadGuestProgress().includes(lesson.id))) {
    checkResults.hidden = false;
    checkResults.innerHTML = `<p class="learn-check-item ok">✓ Вы уже выполнили это задание ранее.</p>`;
  }

  checkBtn?.addEventListener("click", runCheck);

  mentorForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const msg = mentorInput.value.trim();
    if (!msg) return;
    mentorInput.value = "";
    askMentor(msg);
  });
})();
