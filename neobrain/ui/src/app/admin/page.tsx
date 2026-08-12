import type { Metadata } from "next";
import { AdminDashboard } from "@/components/admin/dashboard";

export const metadata: Metadata = {
  title: "Хостинг-Админка",
};

export default function AdminPage() {
  return <AdminDashboard />;
}
