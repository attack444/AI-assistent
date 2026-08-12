import { Route, Routes } from "react-router-dom";
import { Bot, Gamepad2, Settings, Users } from "lucide-react";

import { AdminLayout } from "@/layouts/admin-layout";
import { HomePage } from "@/pages/home";
import { AdminDashboardPage } from "@/pages/admin/dashboard";
import { AdminPlaceholderPage } from "@/pages/admin/placeholder";
import { IdePage } from "@/pages/ide/ide-page";

function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />

      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<AdminDashboardPage />} />
        <Route
          path="users"
          element={
            <AdminPlaceholderPage
              title="Пользователи Neobrain"
              description="Полный список клиентов SaaS, баланс токенов и роли."
              icon={Users}
            />
          }
        />
        <Route
          path="5mb2"
          element={
            <AdminPlaceholderPage
              title="Управление 5mb2.ru"
              description="Релизы, патчи, блог и галерея игровой студии."
              icon={Gamepad2}
            />
          }
        />
        <Route
          path="ai-logs"
          element={
            <AdminPlaceholderPage
              title="Логи ИИ"
              description="История запросов к моделям, токены и стоимость."
              icon={Bot}
            />
          }
        />
        <Route
          path="settings"
          element={
            <AdminPlaceholderPage
              title="Настройки"
              description="Домены, SSO, ключи API и биллинг платформы."
              icon={Settings}
            />
          }
        />
      </Route>

      <Route path="/ide" element={<IdePage />} />
    </Routes>
  );
}

export default App;
