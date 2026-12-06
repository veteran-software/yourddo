// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TroveSnapshot } from '../gearPlanner/trove'
import { TroveContext, useTroveInventory } from '../gearPlanner/troveContext'
import InventoryExplorerPage from './InventoryExplorerPage'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('shows the minimum level for each known holding in the expanded inventory row', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
  const inventory = new TroveSnapshot()
  for (const level of [3, 15, undefined]) inventory.record('Ring of the Stalker', 'Shared Bank', '', 1, 'BtA', level)
  inventory.set('legacy item', ['Shared Bank'])
  function Inventory() {
    const context = useTroveInventory()
    return (
      <TroveContext.Provider value={{ ...context, inventory }}>
        <InventoryExplorerPage />
      </TroveContext.Provider>
    )
  }
  render(
    <MantineProvider env='test'>
      <Inventory />
    </MantineProvider>
  )
  expect(screen.getByRole('button', { name: /legacy item.*Owned/i })).toBeTruthy()
  expect(screen.getAllByText(/This import omits/)).toHaveLength(1)
  expect(screen.queryByText(/quantity unknown|binding unknown/i)).toBeNull()
  const toggle = screen.getByRole('button', { name: /Ring of the Stalker/ })
  expect(toggle.textContent).toContain('×3')
  fireEvent.click(toggle)
  const panel = document.getElementById(toggle.getAttribute('aria-controls') ?? '')
  if (!panel) throw new Error('Expected the expanded inventory panel')
  const details = within(panel)
  await details.findByText('ML 3')
  expect(details.getAllByText('Shared Bank')).toHaveLength(3)
  expect(details.getAllByText(/^ML /).map((el) => el.textContent)).toEqual(['ML 3', 'ML 15'])
})
