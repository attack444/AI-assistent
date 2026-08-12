export type ServerHealth = {
  cpuPercent: number;
  ramFreeGb: number;
  ramTotalGb: number;
  diskFreePercent: number;
};

export type SubscriptionStatus = "active" | "trial" | "past_due" | "canceled";

export type RegisteredUser = {
  id: string;
  name: string;
  email: string;
  site: "neobrain" | "5mb2";
  registeredAt: string;
  plan: string;
  status: SubscriptionStatus;
};

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchServerHealth(): Promise<ServerHealth> {
  await wait(900);
  return {
    cpuPercent: 42,
    ramFreeGb: 5.8,
    ramTotalGb: 16,
    diskFreePercent: 68,
  };
}

export async function fetchRecentUsers(): Promise<RegisteredUser[]> {
  await wait(1300);
  return [
    {
      id: "u_1042",
      name: "Игорь Соколов",
      email: "igor.sokolov@example.com",
      site: "neobrain",
      registeredAt: "2026-08-11 21:14",
      plan: "Pro",
      status: "active",
    },
    {
      id: "u_1041",
      name: "Мария Кузнецова",
      email: "m.kuznetsova@example.com",
      site: "5mb2",
      registeredAt: "2026-08-11 18:47",
      plan: "Игрок+",
      status: "trial",
    },
    {
      id: "u_1040",
      name: "DeepSeek Test QA",
      email: "qa@neobrain.site",
      site: "neobrain",
      registeredAt: "2026-08-11 15:02",
      plan: "Starter",
      status: "past_due",
    },
    {
      id: "u_1039",
      name: "Алексей Ветров",
      email: "a.vetrov@example.com",
      site: "neobrain",
      registeredAt: "2026-08-10 23:59",
      plan: "Business",
      status: "active",
    },
    {
      id: "u_1038",
      name: "Полина Гром",
      email: "polina.grom@example.com",
      site: "5mb2",
      registeredAt: "2026-08-10 20:31",
      plan: "Игрок",
      status: "canceled",
    },
    {
      id: "u_1037",
      name: "Тимур Байков",
      email: "t.baikov@example.com",
      site: "neobrain",
      registeredAt: "2026-08-10 12:05",
      plan: "Pro",
      status: "active",
    },
  ];
}
