import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Button } from '@/components/ui/button'
import { useAsyncAction } from './use-async-action'

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

function Harness({ action }: { action: () => Promise<string> }) {
  const { run, pending } = useAsyncAction(action, { successMessage: 'ok' })
  return (
    <Button loading={pending} onClick={() => void run()}>
      Отправить
    </Button>
  )
}

describe('useAsyncAction', () => {
  it('игнорирует повторные клики, пока запрос выполняется', async () => {
    const user = userEvent.setup()
    let resolve: (value: string) => void = () => {}
    const action = vi.fn(
      () =>
        new Promise<string>((res) => {
          resolve = res
        }),
    )

    render(<Harness action={action} />)
    const button = screen.getByRole('button', { name: /отправить/i })

    await user.click(button)
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')

    // Ten frantic clicks must not queue ten requests.
    for (let index = 0; index < 10; index += 1) {
      await user.click(button)
    }
    expect(action).toHaveBeenCalledTimes(1)

    resolve('done')
    await waitFor(() => expect(button).toBeEnabled())

    await user.click(button)
    expect(action).toHaveBeenCalledTimes(2)
  })

  it('показывает спиннер во время запроса', async () => {
    const user = userEvent.setup()
    const action = vi.fn(() => new Promise<string>(() => {}))

    const { container } = render(<Harness action={action} />)
    expect(container.querySelector('.animate-spin')).toBeNull()

    await user.click(screen.getByRole('button'))
    expect(container.querySelector('.animate-spin')).not.toBeNull()
  })

  it('сообщает об ошибке и снимает блокировку', async () => {
    const user = userEvent.setup()
    const { toast } = await import('sonner')
    const action = vi.fn(() => Promise.reject(new Error('Ошибка: файл не найден')))

    render(<Harness action={action} />)
    await user.click(screen.getByRole('button'))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Ошибка: файл не найден'))
    expect(screen.getByRole('button')).toBeEnabled()
  })
})
