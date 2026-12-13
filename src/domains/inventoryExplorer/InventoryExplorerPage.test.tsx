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

function renderInventory(inventory: TroveSnapshot) {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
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
}

it('shows the minimum level for each known holding in the expanded inventory row', async () => {
  const inventory = new TroveSnapshot()
  for (const level of [3, 15, undefined]) inventory.record('Ring of the Stalker', 'Shared Bank', '', 1, 'BtA', level)
  inventory.set('legacy item', ['Shared Bank'])
  renderInventory(inventory)
  expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Hardcore season' }).disabled).toBe(true)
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

it('shows only the marked holdings when a hardcore season is selected', () => {
  const inventory = new TroveSnapshot()
  inventory.isV5 = true
  inventory.record('Ring', 'Shared Bank', '', 3, 'BtA')
  inventory.record('Ring', 'Finch (Inventory)', 'Finch', 1, 'BtA', undefined, {
    effectNames: ['Symphony of the Fey', 'Mythic Ring Boost +1']
  })
  renderInventory(inventory)
  const ring = () => screen.getByRole('button', { name: /Ring/ })
  expect(ring().textContent).toContain('×4')
  fireEvent.click(screen.getByRole('combobox', { name: 'Hardcore season' }))
  fireEvent.click(screen.getByRole('option', { name: 'Symphony of the Fey' }))
  expect(ring().textContent).toContain('×1')
  fireEvent.click(ring())
  expect(screen.getByText('Finch (Inventory)')).toBeTruthy()
  expect(screen.getByText('Mythic Ring Boost +1')).toBeTruthy()
  expect(screen.queryByText('Shared Bank', { selector: 'p' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(ring().textContent).toContain('×4')
})
