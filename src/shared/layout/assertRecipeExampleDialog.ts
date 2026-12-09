import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect } from 'vitest'

export async function assertRecipeExampleDialog(heading: string) {
  const user = userEvent.setup()
  const trigger = screen.getByRole('button', { name: 'Recipe example' })
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.click(trigger)
  const dialog = within(screen.getByRole('dialog', { name: 'Recipe example' }))
  expect(dialog.getByRole('heading', { name: heading })).toBeTruthy()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  await waitFor(() => {
    expect(document.activeElement).toBe(trigger)
  })
}
