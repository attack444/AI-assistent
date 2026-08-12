import { NextResponse } from "next/server";

import { delay } from "@/server/store";

export async function POST() {
  await delay(2400);

  return NextResponse.json({
    status: "running",
    url: "https://preview-sunduk.neobrain.site",
    container: "sunduk-studio-preview",
    startedAt: new Date().toISOString(),
  });
}
