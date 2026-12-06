import { describe, expect, it } from 'vitest'
import { troveCharacterNames, TroveSnapshot } from '../gearPlanner/trove'
import { filterInventory, inventoryEntries } from './inventory'

describe('Inventory Explorer', () => {
  it('reads the final storage label after a character alias and tolerates incomplete imports', () => {
    const inventory = new TroveSnapshot()
    inventory.set('item', ['Robin (Main) (Bank · Vault)', 'Robin (Inventory', 'Robin ()', 'Equipped'])
    expect(inventoryEntries(inventory)[0].rows.map((row) => row.storage)).toEqual([
      'Bank',
      'Other locations',
      'Other locations',
      'Equipped'
    ])
  })

  it('filters character and shared bank tabs whose names contain parentheses', () => {
    const inventory = new TroveSnapshot()
    inventory.record('Gem', 'Robin (Main) (Bank · Gear (Raid))', 'Robin (Main)', 2, 'BtC')
    inventory.record('Gem', 'Shared Bank · Gear (Raid)', '', 3, 'BtA')
    inventory.set('old gem', ['Shared Crafting Bank · Gear (Raid)', 'Finch (Alt) (Bank · Gear (Raid))'])
    expect(troveCharacterNames(inventory)).toEqual(['Finch (Alt)', 'Robin (Main)'])
    const entries = inventoryEntries(inventory)
    expect(entries.find((entry) => entry.id === 'old gem')?.rows.map((r) => r.character)).toEqual(['', 'Finch (Alt)'])
    const filters = { query: 'gem', character: null, binding: null }
    expect(filterInventory(entries, { ...filters, storage: 'Bank' })[0].total).toBe(2)
    expect(filterInventory(entries, { ...filters, storage: 'Shared Bank' })[0].total).toBe(3)
    expect(filterInventory(entries, { ...filters, storage: 'Other locations' })).toEqual([])
  })

  it('totals the visible stock and leaves earlier imports with unknown quantities', () => {
    const inventory = new TroveSnapshot()
    inventory.record('Magic Item Essence', 'Robin (Inventory)', 'Robin', 7, 'BtC')
    inventory.record('Magic Item Essence', 'Shared Crafting Bank · Main', '', 80, 'BtA')
    inventory.set('old item', ['Robin (Bank)'])
    const entries = inventoryEntries(inventory)
    const filter = { query: '', character: null, storage: null, binding: null }
    expect(filterInventory(entries, filter).map(({ name, total }) => [name, total])).toEqual([
      ['Magic Item Essence', 87],
      ['old item', null]
    ])
    expect(filterInventory(entries, { ...filter, query: 'essence', storage: 'Shared Crafting Bank' })[0].total).toBe(80)
    expect(
      filterInventory(entries, { ...filter, query: 'essence', character: 'Robin', binding: 'character' })[0].total
    ).toBe(7)
  })
})
