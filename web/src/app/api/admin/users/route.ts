import { NextResponse } from "next/server";

import type { SubscriptionStatus } from "@/lib/types";
import { delay, users } from "@/server/store";

export async function GET(request: Request) {
  await delay(1100);

  const params = new URL(request.url).searchParams;
  const query = (params.get("query") ?? "").trim().toLowerCase();
  const status = params.get("status") as SubscriptionStatus | "all" | null;
  const limit = Number(params.get("limit") ?? 0);

  let result = [...users].sort(
    (a, b) => Date.parse(b.registeredAt) - Date.parse(a.registeredAt)
  );

  if (query) {
    result = result.filter(
      (user) =>
        user.name.toLowerCase().includes(query) ||
        user.email.toLowerCase().includes(query)
    );
  }

  if (status && status !== "all") {
    result = result.filter((user) => user.status === status);
  }

  return NextResponse.json({
    total: result.length,
    users: limit > 0 ? result.slice(0, limit) : result,
  });
}
