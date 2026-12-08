import { getTroveOwners, parseTroveCsv, serializeTroveInventory, readTroveInventory, supportsSeasonSearch } from './trove'
import { filterInventory, inventoryEntries } from '../inventoryExplorer/inventory'
import { filterGearPlannerCandidates, prepareGearPlannerCandidates } from './planner'
import { farmingList } from './farming'
import { createGearPlannerSetup } from './setups'
import { createDefaultGearPlannerState } from './setups'
import { addTroveLoadouts, resolveTroveLoadouts } from './troveLoadouts'
import { normalizeGearPlannerSources } from './normalize'
import { assert, describe, expect, it, vi } from 'vitest'
import { replaceScannedEquipment, importTroveV5, readPendingTroveEquipped } from './troveV5'

const snapshot = (name: string, data: unknown) => new File([JSON.stringify(data)], name)
const bank = (name: string) => ({
  Tabs: {
    '0': { Name: 'Tab name', Pages: { '1': { Items: [{ Name: name, Quantity: 2, CharacterName: 'Last Viewer' }] } } }
  }
})

describe('Trove v5 inventory', () => {
  it('combines character and shared snapshots by item name, including equipped singles', async () => {
    const files = [
      snapshot('hero-1-inventory.json', {
        Name: 'Character',
        Inventory: [
          { Name: ' Helm ', Effects: [{ Name: 'Insight' }], Container: 'Equipped', EquipsTo: ['Head'] },
          { Name: 'Helm', Container: 'Equipped', EquipsTo: ['Head'] },
          { Name: 'Spent', Quantity: 0 }
        ]
      }),
      snapshot('hero-2-inventory.json', {
        Inventory: [{ Name: 'Helm', Quantity: 1, CharacterName: 'Alt', Tab: 3, Row: 2, Column: 4 }]
      }),
      snapshot('hero-1-bank.json', { Name: 'Bank Alt', PersonalBank: bank('Sword'), ReincarnationBank: bank('Ring') }),
      snapshot('account.json', { SharedBank: bank('Helm'), CraftingBank: bank('Ingot') }),
      snapshot('preferences.json', { Name: 'Ignored' })
    ]
    const { inventory, equipped, fileCount } = await importTroveV5(files)
    expect(fileCount).toBe(4)
    expect(equipped).toEqual([
      { character: 'Character', name: 'Helm', slots: ['Head'], effectNames: ['Insight'] },
      { character: 'Character', name: 'Helm', slots: ['Head'] }
    ])
    expect(Object.fromEntries(inventory)).toEqual({
      helm: [
        'Character (Equipped · Head)',
        'Alt (Inventory · Tab 3 · Row 2, column 4)',
        'Shared Bank · Tab name · Page 1'
      ],
      sword: ['Bank Alt (Bank · Tab name · Page 1)'],
      ring: ['Bank Alt (Reincarnation Cache · Tab name · Page 1)'],
      ingot: ['Shared Crafting Bank · Tab name · Page 1']
    })
  })
  it('finds only season-marked copies and their matching gear variants after restoring a Trove import', async () => {
    const court = 'The Court of Strahd'
    const symphony = 'Symphony of the Fey'
    const { inventory } = await importTroveV5([
      snapshot('hero-inventory.json', {
        Name: 'Hero',
        Inventory: [
          { Name: 'Ring', WeenieId: 10, Effects: [{ EffectId: '1879310033' }] },
          { Name: 'Ring', WeenieId: 10, Quantity: 3 },
          { Name: 'Ring', WeenieId: 11, AugmentSlots: [{ Effect: { Name: court } }] }
        ]
      }),
      snapshot('account.json', { SharedBank: { Tabs: {}, Items: {
        '1': { Name: 'Ring', WeenieId: 11, Effects: [1879300993], Quantity: 2 }
      } } })
    ])
    vi.stubGlobal('localStorage', { getItem: () => serializeTroveInventory(inventory, '2026-12-07') })
    try {
      const restored = readTroveInventory()
      expect(supportsSeasonSearch(restored)).toBe(true)
      const entries = inventoryEntries(restored)
      const filters = { query: '', character: null, storage: null, binding: null }
      expect(filterInventory(entries, filters)[0].total).toBe(7)
      expect(filterInventory(entries, { ...filters, query: 'stRAhd' })[0].total).toBe(1)
      expect(filterInventory(entries, { ...filters, season: symphony })[0].total).toBe(2)
      expect(filterInventory(entries, { ...filters, season: symphony, character: 'Hero' })).toEqual([])
      expect(filterInventory(entries, { ...filters, season: 'Any hardcore season' })[0].total).toBe(3)

      const records = [10, 11, 12].map(catalogId => ({ name: 'Ring', catalogId, type: 'Ring', minLevel: 10 }))
      const data = normalizeGearPlannerSources([{ fileName: 'ring.json', records }], [])
      const candidates = prepareGearPlannerCandidates(data.itemsBySlot['First Finger'], data, undefined, restored)
      const find = (search: string, exactEffect: boolean) => filterGearPlannerCandidates(candidates, {
        minimumLevel: 1, maximumLevel: 36, setName: null, type: null, search, exactEffect
      }).map(candidate => candidate.item.source.catalogId)
      expect(find(court, true)).toEqual([10])
      expect(find('fey', false)).toEqual([11])
      const feyRing = data.itemsBySlot['First Finger'].find(item => item.source.catalogId === 11)
      assert.isDefined(feyRing)
      expect(getTroveOwners(restored, feyRing, symphony)).toEqual(['Shared Bank'])
      expect(getTroveOwners(restored, feyRing, court)).toBeUndefined()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('requires v5 effect data for season filtering and recognizes older saved v5 imports', async () => {
    const csv = await parseTroveCsv('Name,Quantity,Character,Location,Effects\nRing,3,Hero,Inventory,The Court of Strahd')
    let saved = serializeTroveInventory(csv, '2026-12-07')
    vi.stubGlobal('localStorage', { getItem: () => saved })
    try {
      const legacy = readTroveInventory()
      expect(supportsSeasonSearch(legacy)).toBe(false)
      expect(inventoryEntries(legacy)[0].rows[0].seasons).toEqual([])
      saved = JSON.stringify({ items: [['ring', ['Shared Bank'], [{
        location: 'Shared Bank', character: '', quantity: 1, binding: 'transferable', effectNames: ['Symphony of the Fey']
      }]]] })
      const olderV5 = readTroveInventory()
      expect(supportsSeasonSearch(olderV5)).toBe(true)
      expect(inventoryEntries(olderV5)[0].rows[0].seasons).toEqual(['Symphony of the Fey'])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('replaces queued equipment for scanned inventory owners even when they have nothing equipped', async () => {
    const { equipped, scannedCharacters } = await importTroveV5([
      snapshot('a-inventory.json', { Name: ' robin ', Inventory: [] }),
      snapshot('b-inventory.json', { Inventory: [{ Name: 'Ring', CharacterName: 'Alt', Container: 'Inventory' }] }),
      snapshot('c-bank.json', { Name: 'BankOnly', PersonalBank: bank('Ring') })
    ])
    const old = ['Robin', 'Alt', 'BankOnly', 'Unscanned'].map((character) => ({
      character,
      name: 'Helm',
      slots: ['Head']
    }))
    expect(replaceScannedEquipment(old, equipped, scannedCharacters)).toEqual(old.slice(2))
  })
  it('keeps detected item upgrades and filled sockets in the pending character import', async () => {
    const { equipped } = await importTroveV5([
      snapshot('hero-inventory.json', {
        Name: 'Hero',
        Inventory: [
          {
            Name: 'Ring (Unsuppressed)',
            Container: 'Equipped',
            Effects: [
              { Name: 'Mythic Ring Boost +1' },
              { Name: 'Reaper Enchantment: Power' },
              { Name: 'Upgradeable Item (Black Abbot)' }
            ],
            AugmentSlots: [
              { Name: 'Green Augment Slot', Effect: { Name: 'Topaz of Electric Resistance 10' } },
              { Color: 'Red' },
              { Color: 'Blue', Effect: null }
            ]
          },
          {
            Name: 'Helm',
            Container: 'Equipped',
            Effects: [{ Name: 'Nearly Complete: Insightful Ability Score' }],
            AugmentSlots: [{ Color: 'Yellow' }]
          }
        ]
      })
    ])
    expect(equipped).toEqual([
      {
        character: 'Hero',
        name: 'Ring (Unsuppressed)',
        slots: [],
        effectNames: ['Mythic Ring Boost +1', 'Reaper Enchantment: Power', 'Upgradeable Item (Black Abbot)'],
        upgrades: ['Unsuppressed', 'Mythic Ring Boost +1', 'Reaper Enchantment: Power'],
        slottedAugments: [{ name: 'Topaz of Electric Resistance 10', socket: 'Green Augment Slot' }]
      },
      { character: 'Hero', name: 'Helm', slots: [], effectNames: ['Nearly Complete: Insightful Ability Score'] }
    ])
    expect(readPendingTroveEquipped(JSON.stringify(equipped))).toEqual(equipped)
  })

  it('imports bank-level items alongside older paged snapshots without counting tab reports', async () => {
    const { inventory, fileCount } = await importTroveV5([
      snapshot('account.json', {
        SchemaVersion: 4,
        SharedBank: {
          Tabs: { '8': { Id: 8, Name: 'Metadata name' } },
          Items: { '1': { Name: 'Helm', Quantity: 2, TabName: 'Gear', TabIId: 8 } },
          TabReports: { '8': { TabPages: { '1': { Items: [{ Name: 'Stale Helm' }] } } } }
        },
        CraftingBank: {
          Tabs: { '9': { Id: 9, Name: 'Ingredients' } },
          Items: { '2': { Name: 'Ingot', Quantity: 20, TabIId: 9, CharacterName: 'Last Viewer' } }
        }
      }),
      snapshot('hero-1-bank.json', {
        SchemaVersion: 4,
        Name: 'Hero',
        PersonalBank: {
          Tabs: { '5': { Id: 5, Name: 'Main' } },
          Items: { '3': { Name: 'Shield', TabIId: '5' } }
        },
        ReincarnationBank: { Tabs: {}, Items: {} }
      }),
      snapshot('hero-2-bank.json', { Name: 'Alt', PersonalBank: bank('Ring') })
    ])
    expect(fileCount).toBe(3)
    expect(Object.fromEntries(inventory)).toEqual({
      helm: ['Shared Bank · Gear'],
      ingot: ['Shared Crafting Bank · Ingredients'],
      shield: ['Hero (Bank · Main)'],
      ring: ['Alt (Bank · Tab name · Page 1)']
    })
    expect(inventory.holdings.get('ingot')?.[0]).toMatchObject({ quantity: 20, character: '' })
  })

  it('rejects a damaged batch before replacing ownership, and reports folders without snapshots', async () => {
    const valid = snapshot('hero-1-inventory.json', { Inventory: [{ Name: 'Ring' }] })
    await expect(importTroveV5([valid, new File(['{'], 'account.json')])).rejects.toThrow('account.json')
    await expect(
      importTroveV5([valid, snapshot('hero-1-bank.json', { PersonalBank: { Tabs: { '0': {} } } })])
    ).rejects.toThrow('hero-1-bank.json')
    await expect(importTroveV5([snapshot('unrelated.json', {})])).rejects.toThrow('No Trove v5 snapshots')
  })
})

it.each([1.5, -1, Number.MAX_SAFE_INTEGER + 1])('rejects an invalid snapshot count %s', async (Quantity) => {
  await expect(
    importTroveV5([snapshot('hero-inventory.json', { Inventory: [{ Name: 'Gem', Quantity }] })])
  ).rejects.toThrow()
})

it('rejects mixed server folders while accepting multiple character subfolders on one server', async () => {
  function character(path: string, name: string) {
    const file = snapshot(name + '-inventory.json', { Name: name, Inventory: [{ Name: 'Helm', Quantity: 1 }] })
    return Object.defineProperty(file, 'webkitRelativePath', { value: path + '/' + file.name })
  }
  const first = character('Trove/Shadowdale/Robin', 'Robin')
  await expect(importTroveV5([first, character('Trove/Moonsea/Robin', 'Robin')])).rejects.toThrow(/multiple servers/)
  expect((await importTroveV5([first, character('Trove/Shadowdale/Kite', 'Kite')])).fileCount).toBe(2)
  await expect(importTroveV5([first, character('Trove/Shadowdale/backup', 'ROBIN')]))
    .rejects.toThrow(/Duplicate Trove snapshot/)
  const loose = snapshot('Robin-inventory.json', { Inventory: [] })
  await expect(importTroveV5([loose, loose])).rejects.toThrow(/Duplicate Trove snapshot/)
})

it('skips conflicting equipped levels while accepting exact and unambiguous unlevelled rows', () => {
  const data = normalizeGearPlannerSources([{ fileName: 'ring.json', records: [
    { name: 'Ruby Ring', type: 'Ring', minLevel: 15, enchantments: [{ name: 'Strength' }] }
  ] }], [])
  const row = { character: 'Hero', slots: ['First Finger'], name: 'Ruby Ring' }
  const report = resolveTroveLoadouts([{ ...row, minimumLevel: 16 }, { ...row, slots: ['Second Finger'], minimumLevel: 15 }], data)
  expect(report.issues).toEqual(['Hero · Ruby Ring · Trove reports ML 16. Available catalog levels: 15'])
  expect(report.loadouts[0].equipment['First Finger']).toBeNull()
  expect(report.loadouts[0].equipment['Second Finger']?.minimumLevel).toBe(15)
  const legacy = resolveTroveLoadouts([row], data)
  expect(legacy.issues).toEqual([])
  expect(legacy.loadouts[0].equipment['First Finger']?.minimumLevel).toBe(15)
})

it('uses reported enchantments to identify same-level variants and retains genuine ambiguity', async () => {
  const name = "Epic Treasure Hunter's Spyglass"
  const records = ['Skill: Use Magic Device', 'Skill: Repair'].map((effect, index) => ({
    name, catalogId: index + 1, type: 'Trinket', minLevel: 20,
    enchantments: [{ name: 'True Seeing' }, { name: effect }]
  }))
  const data = normalizeGearPlannerSources([{ fileName: 'trinket.json', records }], [])
  async function resolve(effects: string[]) {
    const { equipped, inventory } = await importTroveV5([snapshot('hero-inventory.json', { Name: 'Finch', Inventory: [{
      Name: name, Container: 'Equipped', MinimumLevel: 20, EquipsTo: ['Trinket'],
      Effects: effects.map(Name => ({ Name }))
    }] })])
    const saved = serializeTroveInventory(inventory, new Date().toISOString())
    vi.stubGlobal('localStorage', { getItem: () => saved })
    try {
      const restored = readTroveInventory()
      const [one, two] = data.itemsBySlot.Trinket
      const known = effects.includes('skill: use magic device')
      expect([one, two].map(item => Boolean(getTroveOwners(restored, item)))).toEqual([known, false])
      const setup = createGearPlannerSetup('test', 'Variant')
      expect([one, two].map(item => {
        setup.equipment.Trinket = item
        return farmingList(setup, restored, 'Finch')[0].status
      })).toEqual(known ? ['Owned', 'Farm'] : ['Check', 'Check'])
    } finally {
      vi.unstubAllGlobals()
    }
    return resolveTroveLoadouts(equipped, data)
  }
  const match = await resolve(['True Seeing', 'skill: use magic device', 'Other bonus'])
  expect(match.issues).toEqual([])
  expect(match.loadouts[0].equipment.Trinket?.source.catalogId).toBe(1)
  for (const effects of [[], ['True Seeing'], ['Skill: Use Magic Device', 'Skill: Repair']]) {
    const ambiguous = await resolve(effects)
    expect(ambiguous.loadouts).toEqual([])
    expect(ambiguous.issues).toEqual(['Finch · ' + name + ' · Multiple catalog matches'])
  }
})

it('keeps pending equipment for same-server partial imports and drops it on a server switch', async () => {
  const scan = async (server: string, character: string) => {
    const file = snapshot(character + '-inventory.json', {
      Name: character, Inventory: [{ Name: 'Helm', Container: 'Equipped', EquipsTo: ['Head'] }]
    })
    Object.defineProperty(file, 'webkitRelativePath', { value: [server, character, file.name].join('/') })
    return importTroveV5([file])
  }
  const finch = await scan('Shadowdale', 'Finch')
  const bard = await scan('Shadowdale', 'Bard')
  const robin = await scan('Cormyr', 'Robin')
  const queued = replaceScannedEquipment([], finch.equipped, finch.scannedCharacters, finch.server)
  const restored = readPendingTroveEquipped(JSON.stringify(queued))
  expect(replaceScannedEquipment(restored, bard.equipped, bard.scannedCharacters, bard.server)
    .map(row => row.character)).toEqual(['Finch', 'Bard'])
  expect(replaceScannedEquipment(restored, robin.equipped, robin.scannedCharacters, robin.server))
    .toEqual([{ ...robin.equipped[0], server: 'cormyr' }])
  expect(replaceScannedEquipment(restored, [], new Set(), robin.server)).toEqual([])
})

it('fills interchangeable sockets in order and flags ambiguous gems or socket kinds', async () => {
  const gems = ['Arrowbound Topaz', 'Brightbane Emerald'].map(name => ({
    name, minLevel: 1, augmentType: 'Yellow', effectsAdded: [], source: {}
  }))
  const resolve = async (colors: string[], reportedColor?: string, catalog = gems) => {
    const data = normalizeGearPlannerSources([{ fileName: 'ring.json', records: [{
      name: 'Test Ring', type: 'Ring', enchantments: [{ name: 'Strength' }], minLevel: 15,
      augments: colors.map(augmentType => ({ augmentType, name: augmentType + ' Augment Slot' }))
    }] }], catalog)
    const { equipped } = await importTroveV5([snapshot('hero-inventory.json', { Name: 'Hero', Inventory: [{
      Name: 'Test Ring', Container: 'Equipped', EquipsTo: ['First Finger'],
      AugmentSlots: gems.map(g => ({ Color: reportedColor, Effect: { Name: g.name } }))
    }] })])
    return resolveTroveLoadouts(equipped, data)
  }
  const result = await resolve(['Green', 'Blue', 'Green'], 'Green')
  expect(result.issues).toEqual([])
  const host = result.loadouts[0].equipment['First Finger']
  if (!host) throw new Error('Expected the imported ring')
  expect(result.loadouts[0].slottedAugments[host.id]).toMatchObject({ 0: gems[0], 2: gems[1] })
  expect((await resolve(['Green', 'Yellow'])).issues).toHaveLength(2)
  expect((await resolve(['Green', 'Green'], 'Green', [...gems, { ...gems[0], minLevel: 10 }])).issues)
    .toEqual(['Hero · Test Ring · Review slotted augment Arrowbound Topaz'])
})

it('uses Trove descriptions only to disambiguate compatible augment variants', async () => {
  const name = 'Sapphire of Good Luck +1'
  const variants = [4, 12].map(minLevel => ({
    name, minLevel, augmentType: 'Blue', effectsAdded: [], source: { description: 'Variant at level ' + String(minLevel) }
  }))
  const data = normalizeGearPlannerSources([{ fileName: 'necklace.json', records: [{
    name: 'Pendant', type: 'Necklace', minLevel: 7, enchantments: [{ name: 'Wisdom' }],
    augments: [{ augmentType: 'Blue', name: 'Blue Augment Slot' }]
  }] }], variants)
  async function importGem(description?: string) {
    const { equipped } = await importTroveV5([snapshot('hero-inventory.json', { Name: 'Hero', Inventory: [{
      Name: 'Pendant', Container: 'Equipped', AugmentSlots: [{ Color: 'Blue', Effect: { Name: name, Description: description } }]
    }] })])
    return resolveTroveLoadouts(readPendingTroveEquipped(JSON.stringify(equipped)), data)
  }
  for (const gem of variants) {
    const result = await importGem(gem.source.description.toUpperCase())
    expect(result.issues).toEqual([])
    expect(Object.values(result.loadouts[0].slottedAugments)[0][0]).toBe(gem)
  }
  for (const description of [undefined, 'Unrecognized description']) {
    const result = await importGem(description)
    expect(result.issues).toEqual(['Hero · Pendant · Review slotted augment ' + name])
    expect(result.loadouts[0].slottedAugments).toEqual({})
  }
})

it('isolates same-name saved loadouts across servers and reuses only a matching server on reimport', () => {
  const data = normalizeGearPlannerSources([{ fileName: 'ring.json', records: [
    { name: 'Ring', type: 'Ring', minLevel: 1, enchantments: [{ name: 'Strength' }] }
  ] }], [])
  const row = { name: 'Ring', slots: ['First Finger'], character: 'Finch' }
  const { loadouts } = resolveTroveLoadouts([row, { ...row, server: 'cormyr' }, { ...row, server: 'moonsea' }], data)
  expect(loadouts).toHaveLength(3)
  let state = createDefaultGearPlannerState()
  const ids = loadouts.map((loadout, i) => {
    state = addTroveLoadouts(state, [{ ...loadout, id: String(i) }])
    return state.activeSetupId
  })
  expect(new Set(ids).size).toBe(3)
  expect(state.setups.map(s => s.name)).toContain('Equipped · Finch · moonsea')
  for (const [i, loadout] of loadouts.entries()) {
    state = addTroveLoadouts(state, [{ ...loadout, id: 'fresh' }])
    expect(state.activeSetupId).toBe(ids[i])
    expect(state.setups).toHaveLength(4)
  }
})
