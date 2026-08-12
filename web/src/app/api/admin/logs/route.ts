import { NextResponse } from "next/server";

import type { LogLevel } from "@/lib/types";
import { aiLogs, delay } from "@/server/store";

export async function GET(request: Request) {
  await delay(900);

  const level = new URL(request.url).searchParams.get("level") as
    | LogLevel
    | "all"
    | null;

  const entries =
    level && level !== "all"
      ? aiLogs.filter((entry) => entry.level === level)
      : aiLogs;

  return NextResponse.json({ entries });
}
