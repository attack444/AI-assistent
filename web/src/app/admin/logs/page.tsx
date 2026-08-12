import type { Metadata } from "next";

import { AiLogs } from "@/components/admin/ai-logs";

export const metadata: Metadata = {
  title: "Логи ИИ",
};

export default function AdminLogsPage() {
  return (
    <div className="mx-auto w-full max-w-7xl">
      <AiLogs />
    </div>
  );
}
