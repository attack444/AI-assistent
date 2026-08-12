import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

import { ThemeProvider } from '@/components/theme/theme-provider'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AdminLayout } from './admin-layout'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function renderAdmin() {
  return render(
    <MemoryRouter initialEntries={['/admin']}>
      <ThemeProvider>
        <TooltipProvider>
          <Routes>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<div>Рабочая зона</div>} />
            </Route>
          </Routes>
        </TooltipProvider>
      </ThemeProvider>
    </MemoryRouter>,
  )
}

describe('AdminLayout', () => {
  it('открывает мобильное меню по кнопке-бургеру', async () => {
    const user = userEvent.setup()
    renderAdmin()

    expect(screen.queryByRole('dialog')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Открыть меню' }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeInTheDocument()

    const links = screen.getAllByRole('link', { name: 'Мониторинг VPS' })
    expect(links.length).toBeGreaterThan(0)
  })

  it('переключает тему кнопкой в шапке', async () => {
    const user = userEvent.setup()
    renderAdmin()

    const initialDark = document.documentElement.classList.contains('dark')
    await user.click(screen.getAllByTestId('mode-toggle')[0])

    await waitFor(() =>
      expect(document.documentElement.classList.contains('dark')).toBe(!initialDark),
    )
  })

  it('выставляет игровой бренд на разделе 5mb2', () => {
    render(
      <MemoryRouter initialEntries={['/admin/5mb2']}>
        <ThemeProvider>
          <TooltipProvider>
            <Routes>
              <Route path="/admin" element={<AdminLayout />}>
                <Route path="5mb2" element={<div>5mb2</div>} />
              </Route>
            </Routes>
          </TooltipProvider>
        </ThemeProvider>
      </MemoryRouter>,
    )

    expect(document.documentElement.dataset.brand).toBe('5mb2')
  })
})
