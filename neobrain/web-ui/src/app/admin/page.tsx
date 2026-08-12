import type { Metadata } from "next";
import { AdminDashboard } from "@/components/admin/dashboard";

export const metadata: Metadata = {
  title: "Админка",
  description: "Мониторинг VPS и пользователи экосистемы NeoBrain",
};

export default function AdminPage() {
  return <AdminDashboard />;
}
