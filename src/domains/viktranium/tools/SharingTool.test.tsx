// @vitest-environment jsdom

import { MantineProvider } from '@mantine/core'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { calculateFinishedItem, calculateIngredients, getSelectedAugments } from '../logic.ts'
import { createViktraniumTestData } from '../test-fixture.ts'
import SharingTool from './SharingTool.tsx'

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { addEventListener: vi.fn(), removeEventListener: vi.fn() }
  })
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
})

afterEach(cleanup)

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing test fixture value')
  return value
}

const build = () => {
  const data = createViktraniumTestData()
  const item = required(data.indexes.itemById.get('item-heroic-crafted'))
  const selected = { 'slot-red': 'augment-red' }
  return {
    finished: calculateFinishedItem(item, selected, data),
    ingredients: calculateIngredients(item, getSelectedAugments(item, selected, data), data)
  }
}

describe('SharingTool', () => {
  it('copies the derived forum export and announces success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const user = userEvent.setup()
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(
      <MantineProvider env='test'>
        <SharingTool {...build()} />
      </MantineProvider>
    )

    await user.click(screen.getByRole('button', { name: 'Copy Forum' }))
    expect(writeText.mock.calls[0]?.[0]).toContain('[b]Cruel Baton[/b]')
    expect((await screen.findByRole('status')).textContent).toContain('Forum BBCode copied.')
  })

  it('offers manual copying when clipboard access fails', async () => {
    const user = userEvent.setup()
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) }
    })
    render(
      <MantineProvider env='test'>
        <SharingTool {...build()} />
      </MantineProvider>
    )

    await user.click(screen.getByRole('button', { name: 'Copy Forum' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Copy failed')
  })
})

it('copies a long Discord export in ordered messages and offers the full attachment', async () => {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
  const user = userEvent.setup()
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  const setup = build()
  const warnings = Array.from({ length: 120 }, (_, i) => 'Unique detailed crafting warning number ' + String(i))
  render(<MantineProvider env='test'><SharingTool {...setup} finished={{ ...setup.finished, warnings }} /></MantineProvider>)
  const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Discord message' })
  expect(select.options.length).toBeGreaterThan(1)
  for (let index = 0; index < select.options.length; index++) {
    fireEvent.change(select, { target: { value: String(index) } })
    await user.click(screen.getByRole('button', { name: 'Copy Discord message ' + String(index + 1) }))
  }
  const messages = writeText.mock.calls.map(([text]) => text)
  expect(messages.every(m => m.length > 0 && m.length <= 2000)).toBe(true)
  expect(messages.join('\n').split('\n').filter(line => line.includes('Unique detailed'))).toEqual(warnings.map(w => '- ' + w))
  await user.click(screen.getByText('Download share text'))
  expect(screen.getByRole('button', { name: 'Download Discord Markdown' })).toBeTruthy()
})
