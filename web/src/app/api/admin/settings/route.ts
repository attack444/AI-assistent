import { NextResponse } from "next/server";

import { delay } from "@/server/store";

export async function POST(request: Request) {
  await delay(1300);

  const body = (await request.json()) as Record<string, unknown>;

  if (typeof body.hostname === "string" && body.hostname.trim() === "") {
    return NextResponse.json(
      { message: "Имя хоста не может быть пустым" },
      { status: 400 }
    );
  }

  return NextResponse.json({ saved: true, settings: body });
}
