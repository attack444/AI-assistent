import { Route, Routes } from "react-router-dom";

import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { AdminSidebar } from "@/pages/admin/admin-sidebar";
import { AdminHeader } from "@/pages/admin/admin-header";
import { MonitoringPage } from "@/pages/admin/sections/monitoring-page";
import { UsersPage } from "@/pages/admin/sections/users-page";
import { GamesPage } from "@/pages/admin/sections/games-page";
import { AiLogsPage } from "@/pages/admin/sections/ai-logs-page";
import { SettingsPage } from "@/pages/admin/sections/settings-page";

/** Главная хостинг-админка: сайдбар + рабочая зона, полностью адаптивная. */
export function AdminPage() {
  return (
    <SidebarProvider>
      <AdminSidebar />
      <SidebarInset>
        <AdminHeader />
        <main className="flex-1 overflow-x-hidden p-4 sm:p-6">
          <Routes>
            <Route index element={<MonitoringPage />} />
            <Route path="users" element={<UsersPage />} />
            <Route path="5mb2" element={<GamesPage />} />
            <Route path="ai-logs" element={<AiLogsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Routes>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
