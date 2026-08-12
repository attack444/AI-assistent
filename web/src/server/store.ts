import type {
  AiLogEntry,
  GameRelease,
  ServerHealth,
  User,
} from "@/lib/types";

/**
 * In-memory demo store. The real panel talks to PostgreSQL through the Express
 * API; until that is wired up the route handlers read and mutate this module so
 * the UI exercises the same loading, empty, error and optimistic-update paths.
 */

/** Artificial latency so skeleton loaders are actually observable. */
export function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Fixed epoch keeps server output stable between renders of the same session. */
const EPOCH = Date.UTC(2026, 7, 12, 8, 0, 0);

function ago(ms: number) {
  return new Date(EPOCH - ms).toISOString();
}

/** Deterministic 0..1 noise so metric history looks organic but reproducible. */
function noise(seed: number) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function series(base: number, spread: number, seed: number, points = 24) {
  return Array.from({ length: points }, (_, i) =>
    Math.min(100, Math.max(2, Math.round(base + (noise(seed + i) - 0.5) * spread)))
  );
}

export function getServerHealth(): ServerHealth {
  // Drift the readings on a one-minute cadence so refreshing feels live.
  const tick = Math.floor(Date.now() / 60_000);

  const cpuHistory = series(38, 34, tick);
  const ramHistory = series(61, 18, tick + 100);
  const diskHistory = series(74, 4, tick + 200);

  const cpu = cpuHistory[cpuHistory.length - 1];
  const ram = ramHistory[ramHistory.length - 1];
  const disk = diskHistory[diskHistory.length - 1];

  const totalRamGb = 32;
  const freeRamGb = Number((totalRamGb * (1 - ram / 100)).toFixed(1));
  const totalDiskGb = 480;
  const usedDiskGb = Math.round(totalDiskGb * (disk / 100));

  return {
    host: "vps-neobrain-01 · Selectel · Москва",
    uptimeHours: 1187,
    collectedAt: new Date().toISOString(),
    metrics: [
      {
        id: "cpu",
        label: "Загрузка CPU",
        percent: cpu,
        display: `${cpu}%`,
        hint: "8 vCPU · средняя за 1 мин",
        level: cpu >= 85 ? "crit" : cpu >= 65 ? "warn" : "ok",
        history: cpuHistory,
      },
      {
        id: "ram",
        label: "Свободно RAM",
        percent: ram,
        display: `${freeRamGb} ГБ`,
        hint: `занято ${(totalRamGb - freeRamGb).toFixed(1)} из ${totalRamGb} ГБ`,
        level: ram >= 90 ? "crit" : ram >= 75 ? "warn" : "ok",
        history: ramHistory,
      },
      {
        id: "disk",
        label: "Место на диске",
        percent: disk,
        display: `${disk}%`,
        hint: `${usedDiskGb} из ${totalDiskGb} ГБ NVMe`,
        level: disk >= 90 ? "crit" : disk >= 70 ? "warn" : "ok",
        history: diskHistory,
      },
    ],
  };
}

export const users: User[] = [
  {
    id: "usr_01",
    name: "Алексей Ковалёв",
    email: "a.kovalev@sunduk.studio",
    plan: "pro",
    status: "active",
    registeredAt: ago(2 * HOUR),
    tokensSpent: 184_320,
    projects: 4,
  },
  {
    id: "usr_02",
    name: "Мария Дегтярёва",
    email: "maria@degtyareva.dev",
    plan: "starter",
    status: "trial",
    registeredAt: ago(6 * HOUR),
    tokensSpent: 12_480,
    projects: 1,
  },
  {
    id: "usr_03",
    name: "Игорь Пантелеев",
    email: "igor.p@5mb2.ru",
    plan: "enterprise",
    status: "active",
    registeredAt: ago(DAY),
    tokensSpent: 942_115,
    projects: 12,
  },
  {
    id: "usr_04",
    name: "Ольга Смирнова",
    email: "o.smirnova@retail-ns.ru",
    plan: "pro",
    status: "past_due",
    registeredAt: ago(2 * DAY),
    tokensSpent: 331_002,
    projects: 3,
  },
  {
    id: "usr_05",
    name: "Дмитрий Раков",
    email: "d.rakov@gmail.com",
    plan: "free",
    status: "active",
    registeredAt: ago(3 * DAY),
    tokensSpent: 2_140,
    projects: 1,
  },
  {
    id: "usr_06",
    name: "Екатерина Лозовая",
    email: "kate@lozovaya.design",
    plan: "starter",
    status: "canceled",
    registeredAt: ago(4 * DAY),
    tokensSpent: 58_900,
    projects: 2,
  },
  {
    id: "usr_07",
    name: "Артём Гусев",
    email: "artem.gusev@fintrack.io",
    plan: "pro",
    status: "active",
    registeredAt: ago(5 * DAY),
    tokensSpent: 274_610,
    projects: 6,
  },
  {
    id: "usr_08",
    name: "Никита Северов",
    email: "n.severov@yandex.ru",
    plan: "free",
    status: "trial",
    registeredAt: ago(6 * DAY),
    tokensSpent: 860,
    projects: 1,
  },
  {
    id: "usr_09",
    name: "Полина Ветрова",
    email: "polina@vetrova.studio",
    plan: "starter",
    status: "active",
    registeredAt: ago(8 * DAY),
    tokensSpent: 44_300,
    projects: 2,
  },
  {
    id: "usr_10",
    name: "Сергей Бабичев",
    email: "s.babichev@logistika-r.ru",
    plan: "enterprise",
    status: "active",
    registeredAt: ago(11 * DAY),
    tokensSpent: 1_204_770,
    projects: 18,
  },
  {
    id: "usr_11",
    name: "Валерия Ким",
    email: "v.kim@edtech.pro",
    plan: "pro",
    status: "trial",
    registeredAt: ago(13 * DAY),
    tokensSpent: 91_450,
    projects: 3,
  },
  {
    id: "usr_12",
    name: "Роман Одинцов",
    email: "roman@odintsov.games",
    plan: "free",
    status: "canceled",
    registeredAt: ago(15 * DAY),
    tokensSpent: 5_120,
    projects: 1,
  },
];

export const releases: GameRelease[] = [
  {
    id: "rel_01",
    title: "Neon Drift — крупный патч 1.4: новый режим «Погоня»",
    game: "Neon Drift",
    version: "1.4.0",
    kind: "patch",
    state: "draft",
    updatedAt: ago(3 * HOUR),
    views: 0,
  },
  {
    id: "rel_02",
    title: "Anomaly Zero выходит в раннем доступе",
    game: "Anomaly Zero",
    version: "0.9.2",
    kind: "announce",
    state: "published",
    updatedAt: ago(20 * HOUR),
    views: 14_820,
  },
  {
    id: "rel_03",
    title: "Pixel Fury — релиз саундтрека",
    game: "Pixel Fury",
    version: "2.1.0",
    kind: "release",
    state: "published",
    updatedAt: ago(2 * DAY),
    views: 8_431,
  },
  {
    id: "rel_04",
    title: "Итоги геймджема 5mb2 Winter Jam",
    game: "Студия",
    version: "—",
    kind: "news",
    state: "draft",
    updatedAt: ago(3 * DAY),
    views: 0,
  },
  {
    id: "rel_05",
    title: "Neon Drift — хотфикс сетевых сессий",
    game: "Neon Drift",
    version: "1.3.7",
    kind: "patch",
    state: "published",
    updatedAt: ago(6 * DAY),
    views: 5_204,
  },
];

export const aiLogs: AiLogEntry[] = [
  {
    id: "log_01",
    createdAt: ago(4 * 60_000),
    model: "deepseek-chat",
    action: "agent.run · правка компонента Header",
    user: "a.kovalev@sunduk.studio",
    level: "info",
    tokens: 4_120,
    costRub: 1.84,
    latencyMs: 2_140,
  },
  {
    id: "log_02",
    createdAt: ago(11 * 60_000),
    model: "claude-sonnet",
    action: "seo.audit · retail-ns.ru",
    user: "o.smirnova@retail-ns.ru",
    level: "warn",
    tokens: 18_940,
    costRub: 46.2,
    latencyMs: 9_870,
  },
  {
    id: "log_03",
    createdAt: ago(26 * 60_000),
    model: "deepseek-chat",
    action: "agent.quote · оценка задачи",
    user: "igor.p@5mb2.ru",
    level: "info",
    tokens: 610,
    costRub: 0.27,
    latencyMs: 640,
  },
  {
    id: "log_04",
    createdAt: ago(48 * 60_000),
    model: "claude-sonnet",
    action: "deploy.plan · anomaly-zero",
    user: "igor.p@5mb2.ru",
    level: "error",
    tokens: 2_310,
    costRub: 5.6,
    latencyMs: 31_200,
  },
  {
    id: "log_05",
    createdAt: ago(70 * 60_000),
    model: "mock-local",
    action: "chat.stream · вопрос по биллингу",
    user: "d.rakov@gmail.com",
    level: "info",
    tokens: 340,
    costRub: 0,
    latencyMs: 180,
  },
  {
    id: "log_06",
    createdAt: ago(2 * HOUR),
    model: "deepseek-chat",
    action: "seo.meta · генерация мета-тегов",
    user: "artem.gusev@fintrack.io",
    level: "info",
    tokens: 1_890,
    costRub: 0.84,
    latencyMs: 1_320,
  },
  {
    id: "log_07",
    createdAt: ago(5 * HOUR),
    model: "claude-sonnet",
    action: "agent.run · рефакторинг API-слоя",
    user: "s.babichev@logistika-r.ru",
    level: "info",
    tokens: 52_400,
    costRub: 128.9,
    latencyMs: 18_400,
  },
  {
    id: "log_08",
    createdAt: ago(9 * HOUR),
    model: "deepseek-chat",
    action: "agent.run · превышен лимит токенов",
    user: "v.kim@edtech.pro",
    level: "error",
    tokens: 0,
    costRub: 0,
    latencyMs: 90,
  },
];
