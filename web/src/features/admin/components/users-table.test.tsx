import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

import { TooltipProvider } from '@/components/ui/tooltip'
import { UsersTable } from './users-table'
import type { NeobrainUser } from '@/data/types'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const users: NeobrainUser[] = [
  {
    id: 'usr_01',
    name: 'Анна Ковалёва',
    email: 'anna@studio-mint.ru',
    plan: 'Pro',
    status: 'active',
    amount: 2490,
    projects: 4,
    registeredAt: new Date().toISOString(),
  },
  {
    id: 'usr_02',
    name: 'Дмитрий Раков',
    email: 'rakov@indieforge.io',
    plan: 'Free',
    status: 'canceled',
    amount: 0,
    projects: 0,
    registeredAt: new Date().toISOString(),
  },
]

function renderTable(props: Partial<Parameters<typeof UsersTable>[0]> = {}) {
  return render(
    <TooltipProvider>
      <UsersTable users={users} loading={false} onChanged={() => {}} {...props} />
    </TooltipProvider>,
  )
}

describe('UsersTable', () => {
  it('показывает скелетоны вместо строк, пока данные грузятся', () => {
    const { container } = renderTable({ users: undefined, loading: true })

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0)
    expect(screen.queryByText('Анна Ковалёва')).toBeNull()
  })

  it('рендерит пользователей и статус подписки', () => {
    renderTable()

    expect(screen.getByText('Анна Ковалёва')).toBeInTheDocument()
    expect(screen.getByText('Активна')).toBeInTheDocument()
    expect(screen.getByText('Отменена')).toBeInTheDocument()
  })

  it('блокирует продление для отменённой подписки', () => {
    renderTable()

    const buttons = screen.getAllByRole('button', { name: /продлить/i })
    expect(buttons[0]).toBeEnabled()
    expect(buttons[1]).toBeDisabled()
  })

  it('оборачивает таблицу в контейнер с горизонтальным скроллом', () => {
    const { container } = renderTable()
    const wrapper = container.querySelector('[data-slot="table-container"]')

    expect(wrapper).not.toBeNull()
    expect(wrapper).toHaveClass('overflow-x-auto')
  })
})
