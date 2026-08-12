import type { Metadata } from "next";

import { ReleasesBoard } from "@/components/admin/releases-board";

export const metadata: Metadata = {
  title: "Управление 5mb2.ru",
};

export default function Admin5mb2Page() {
  return (
    <div className="mx-auto w-full max-w-7xl">
      <ReleasesBoard />
    </div>
  );
}
