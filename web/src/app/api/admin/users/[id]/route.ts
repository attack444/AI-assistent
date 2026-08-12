import { NextResponse } from "next/server";

import type { SubscriptionStatus } from "@/lib/types";
import { delay, users } from "@/server/store";

const ALLOWED: SubscriptionStatus[] = [
  "active",
  "trial",
  "past_due",
  "canceled",
];

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  await delay(1200);

  const user = users.find((item) => item.id === id);
  if (!user) {
    return NextResponse.json(
      { message: "Пользователь не найден" },
      { status: 404 }
    );
  }

  const body = (await request.json()) as { status?: SubscriptionStatus };
  if (!body.status || !ALLOWED.includes(body.status)) {
    return NextResponse.json(
      { message: "Недопустимый статус подписки" },
      { status: 400 }
    );
  }

  user.status = body.status;
  return NextResponse.json({ user });
}
