import { Navigate, Route, Routes } from 'react-router-dom'

import { AdminLayout } from '@/features/admin/admin-layout'
import { MonitoringPage } from '@/features/admin/pages/monitoring-page'
import { UsersPage } from '@/features/admin/pages/users-page'
import { SitePage } from '@/features/admin/pages/site-page'
import { AiLogsPage } from '@/features/admin/pages/ai-logs-page'
import { SettingsPage } from '@/features/admin/pages/settings-page'
import { IdePage } from '@/features/ide/ide-page'
import { HomePage } from '@/pages/home-page'
import { NotFoundPage } from '@/pages/not-found-page'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<MonitoringPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="5mb2" element={<SitePage />} />
        <Route path="ai-logs" element={<AiLogsPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="/ide" element={<IdePage />} />
      <Route path="/404" element={<NotFoundPage />} />
      <Route path="*" element={<Navigate to="/404" replace />} />
    </Routes>
  )
}
