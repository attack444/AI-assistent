import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/components/theme-provider";
import { AdminLayout } from "@/layouts/AdminLayout";
import { AdminDashboardPage, AdminPlaceholderPage } from "@/pages/AdminPage";
import { IdePage } from "@/pages/IdePage";
import { HomePage } from "@/pages/HomePage";

export default function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<AdminDashboardPage />} />
            <Route
              path="users"
              element={
                <AdminPlaceholderPage
                  title="Пользователи Neobrain"
                  hint="Управление аккаунтами SaaS и балансами токенов."
                />
              }
            />
            <Route
              path="5mb2"
              element={
                <AdminPlaceholderPage
                  title="Управление 5mb2.ru"
                  hint="CMS студии игр: релизы, новости, галерея."
                />
              }
            />
            <Route
              path="ai-logs"
              element={
                <AdminPlaceholderPage
                  title="Логи ИИ"
                  hint="Запросы к моделям, стоимость и кэш-хиты."
                />
              }
            />
            <Route
              path="settings"
              element={
                <AdminPlaceholderPage
                  title="Настройки"
                  hint="Домены, ключи LLM, биллинг и уведомления."
                />
              }
            />
          </Route>
          <Route path="/ide" element={<IdePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      <Toaster
        position="bottom-right"
        theme="system"
        richColors
        closeButton
        toastOptions={{
          classNames: {
            toast: "border border-border bg-card text-card-foreground shadow-lg",
          },
        }}
      />
    </ThemeProvider>
  );
}
