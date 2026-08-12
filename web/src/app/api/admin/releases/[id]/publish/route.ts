import { NextResponse } from "next/server";

import { delay, releases } from "@/server/store";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  await delay(1400);

  const release = releases.find((item) => item.id === id);

  if (!release) {
    return NextResponse.json(
      { message: "Материал не найден" },
      { status: 404 }
    );
  }

  if (release.state === "published") {
    return NextResponse.json(
      { message: "Материал уже опубликован" },
      { status: 409 }
    );
  }

  release.state = "published";
  release.updatedAt = new Date().toISOString();

  return NextResponse.json({ release });
}
