// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import CharacterBuilderPage from './CharacterBuilderPage'
import { newBuild } from './model'

vi.mock(import('./catalog'), async (original) => ({
  ...(await original()),
  loadCharacterCatalog: vi.fn().mockRejectedValue(new Error('Catalog offline'))
}))

const key = 'yourddo:character-builder:v1'
afterEach(() => {
  cleanup()
  localStorage.removeItem(key)
  vi.unstubAllGlobals()
})

it('requires confirmation and resets only the active saved build in place', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
  const user = userEvent.setup()
  const other = { id: 1, build: { ...newBuild(), name: 'Bard', racialAP: 4 } }
  const build = { ...newBuild(), name: 'Warlock', supremeTome: 8, unlocks: [24] }
  build.levels[0].classId = 1879098842
  build.levels[35].decisions.push({ kind: 'ability', ability: 'Charisma' })
  const raw = JSON.stringify({ active: 2, characters: [other, { id: 2, build }] })
  localStorage.setItem(key, raw)
  render(
    <MantineProvider env='test'>
      <CharacterBuilderPage />
    </MantineProvider>
  )

  const trigger = screen.getByRole('button', { name: 'Reset build' })
  await user.click(trigger)
  const dialog = () => within(screen.getByRole('dialog', { name: 'Reset this build?' }))
  expect(dialog().getByText('Warlock')).toBeDefined()
  await user.click(dialog().getByRole('button', { name: 'Cancel' }))
  expect(localStorage.getItem(key)).toBe(raw)
  await user.click(trigger)
  await user.click(dialog().getByRole('button', { name: 'Reset build' }))
  expect(JSON.parse(localStorage.getItem(key) ?? 'null')).toEqual({
    active: 2,
    characters: [other, { id: 2, build: { ...newBuild(), name: 'Warlock' } }]
  })
})
