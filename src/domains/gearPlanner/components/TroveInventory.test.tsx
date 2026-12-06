// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { TroveProvider } from './TroveInventory'
import { useTroveInventory } from '../troveContext'
import { readTroveInventory, TroveSnapshot, serializeTroveInventory, troveStorageKey } from '../trove'

afterEach(() => {
  cleanup()
  localStorage.clear()
})
it('refreshes imported ownership across tabs and clears the owned-only filter after a remote clear', () => {
  const { result } = renderHook(useTroveInventory, { wrapper: TroveProvider })
  const saved = new TroveSnapshot()
  saved.record('Audit gem', 'Shared Bank', '', 2, '')
  const time = '2026-12-05T12:00:00Z'
  localStorage.setItem(troveStorageKey, serializeTroveInventory(saved, time))
  const notify = (key: string | null) => {
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }))
    })
  }
  notify('unrelated')
  expect(result.current.inventory.size).toBe(0)
  notify(troveStorageKey)
  expect(result.current.inventory.get('audit gem')).toEqual(['Shared Bank'])
  expect(result.current.importedAt).toBe(time)
  act(() => {
    result.current.setOwnedOnly(true)
  })
  localStorage.clear()
  notify(null)
  expect(result.current.inventory.size).toBe(0)
  expect(result.current.ownedOnly).toBe(false)
})

it('keeps inventory and queued equipment from the most recently started import', async () => {
  const { result } = renderHook(useTroveInventory, { wrapper: TroveProvider })
  const snapshot = (name: string) => JSON.stringify({
    Name: 'Robin', Inventory: [{ Name: name, Container: 'Equipped', EquipsTo: ['Head'] }]
  })
  const slow = Promise.withResolvers<string>()
  const file = (text: () => Promise<string>) => Object.assign(new File([], 'hero-inventory.json'), { text })
  const first = result.current.importFiles([file(() => slow.promise)], 'Trove v5')
  await act(async () => {
    await result.current.importFiles([file(() => Promise.resolve(snapshot('New Hat')))], 'Trove v5')
    slow.resolve(snapshot('Old Helm'))
    expect(await first).toBeUndefined()
  })
  expect([...result.current.inventory.keys()]).toEqual(['new hat'])
  expect([...readTroveInventory().keys()]).toEqual(['new hat'])
  expect(result.current.pendingEquipped.map(row => row.name)).toEqual(['New Hat'])
})
