import { NextResponse } from "next/server";

import { delay } from "@/server/store";
import { contents, tree } from "@/server/workspace";

export async function GET() {
  await delay(800);
  return NextResponse.json({ tree, contents });
}
