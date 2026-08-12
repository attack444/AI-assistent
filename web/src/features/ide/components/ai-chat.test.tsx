import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { AiChat } from './ai-chat'

describe('AiChat', () => {
  it('отправляет сообщение и дожидается ответа агента', async () => {
    const user = userEvent.setup()
    render(<AiChat activePath="src/components/Hero.tsx" />)

    const input = screen.getByTestId('chat-input')
    const send = screen.getByTestId('chat-send')

    expect(send).toBeDisabled()

    await user.type(input, 'Найди ошибку в шлюзе')
    expect(send).toBeEnabled()

    await user.click(send)

    expect(screen.getByText('Найди ошибку в шлюзе')).toBeInTheDocument()
    expect(send).toBeDisabled()
    expect(input).toHaveValue('')

    await waitFor(
      () => expect(screen.getByText(/src\/components\/Hero\.tsx/)).toBeInTheDocument(),
      { timeout: 8000 },
    )

    // The button stays disabled once the draft is empty, but it must stop
    // reporting itself as busy.
    await waitFor(() => expect(send).not.toHaveAttribute('aria-busy'), { timeout: 8000 })

    await user.type(input, 'ещё задача')
    expect(send).toBeEnabled()
  }, 20000)

  it('переносит строку по Shift+Enter вместо отправки', async () => {
    const user = userEvent.setup()
    render(<AiChat activePath={undefined} />)

    const input = screen.getByTestId('chat-input')
    await user.type(input, 'первая строка{Shift>}{Enter}{/Shift}вторая строка')

    expect(input).toHaveValue('первая строка\nвторая строка')
  })
})
