import type { Metadata } from "next";

import { HealthCards } from "@/components/admin/health-cards";
import { RecentUsersCard } from "@/components/admin/recent-users-card";
import { StatStrip } from "@/components/admin/stat-strip";

export const metadata: Metadata = {
  title: "Мониторинг VPS",
};

export default function AdminDashboardPage() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 md:gap-6">
      <StatStrip />
      <HealthCards />
      <RecentUsersCard />
    </div>
  );
}
