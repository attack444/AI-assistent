import { NextResponse } from "next/server";

import { delay, getServerHealth } from "@/server/store";

export async function GET() {
  await delay(700);
  return NextResponse.json(getServerHealth());
}
