import { NextResponse } from "next/server";

import { delay, releases } from "@/server/store";

export async function GET() {
  await delay(1000);
  return NextResponse.json({ releases });
}
