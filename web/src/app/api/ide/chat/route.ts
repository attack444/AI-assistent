import { NextResponse } from "next/server";

import { delay } from "@/server/store";
import { draftAgentReply } from "@/server/workspace";

export async function POST(request: Request) {
  const body = (await request.json()) as { prompt?: string };
  const prompt = body.prompt?.trim();

  if (!prompt) {
    return NextResponse.json(
      { message: "Пустой запрос — напишите, что нужно сделать" },
      { status: 400 }
    );
  }

  // Roughly proportional to prompt length, the way a real completion behaves.
  await delay(Math.min(2600, 900 + prompt.length * 12));

  return NextResponse.json({
    reply: draftAgentReply(prompt),
    tokens: Math.round(prompt.length * 1.6) + 240,
  });
}
