// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { TroveProvider } from './TroveInventory'
import { useTroveInventory } from '../troveContext'
import { TroveSnapshot, serializeTroveInventory, troveStorageKey } from '../trove'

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
