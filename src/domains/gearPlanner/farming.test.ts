import { normalizeGearPlannerSources } from './normalize'
import { filterGearPlannerCandidates, prepareGearPlannerCandidates } from './planner'
import { importTroveV5 } from './troveV5'
import { expect, it } from 'vitest'
import { createGearPlannerSetup } from './setups'
import { farmingList, farmTaskKey } from './farming'
import { parseTroveCsv, TroveSnapshot } from './trove'
import type { GearPlannerSlot } from './gearPlanner.types'

function ringSetup() {
  const setup = createGearPlannerSetup('test', 'Ring setup')
  for (const slot of ['First Finger', 'Second Finger'] as GearPlannerSlot[]) {
    setup.equipment[slot] = {
      id: slot,
      slot,
      sourceFile: 'ring.json',
      minimumLevel: 1,
      source: {
        name: 'Ruby Ring',
        dropLocations: [{ questWildernessChain: 'The Vault', whichChestPerson: 'End chest' }, { vendorName: 'Trader' }]
      }
    }
  }
  return setup
}
it('counts inventory only for matching server setups and retains compatibility with unspecified servers', () => {
  const setup = ringSetup()
  const inventory = new TroveSnapshot()
  inventory.record('Ruby Ring', 'Shared Bank', '', 2, 'BtA')
  inventory.server = 'moonsea'
  setup.troveServer = 'Cormyr'
  expect(farmingList(setup, inventory, '')[0].status).toBe('Farm')
  setup.troveServer = 'Moonsea'
  expect(farmingList(setup, inventory, '')[0].status).toBe('Owned')
  delete inventory.server
  expect(farmingList(setup, inventory, '')[0].status).toBe('Owned')
})

it('allocates copies to the target first, then transferable stock, and farms a shortfall despite a bound alt copy', async () => {
  const prefix = 'Name,Character,Location,Quantity,Binding\n'
  const inventory = await parseTroveCsv(prefix + 'Ruby Ring,Alt,Bank,5,BtC\nRuby Ring,Hero,Inventory,1,BtA')
  const tasks = farmingList(ringSetup(), inventory, 'Hero')
  expect(tasks.map((t) => [t.status, t.quantity, t.group])).toEqual([
    ['Owned', 1, 'Hero (Inventory)'],
    ['Farm', 1, '']
  ])
  expect(tasks[1].notes).toEqual(['Alt (Bank) · Character-bound'])
  const bank = await parseTroveCsv(prefix + 'Ruby Ring,-,SharedBank,3,BtA')
  expect(farmingList(ringSetup(), bank, 'Hero')).toMatchObject([
    { status: 'Collect', quantity: 2, group: 'Shared Bank' }
  ])
})
it('keeps old imports usable without inventing extra copies', () => {
  const tasks = farmingList(ringSetup(), new Map([['ruby ring', ['Hero (Bank)']]]), 'Hero')
  expect(tasks.map((t) => [t.status, t.quantity])).toEqual([
    ['Owned', 1],
    ['Check', 1]
  ])
  expect(farmingList(ringSetup(), new Map(), '')).toMatchObject([{ status: 'Farm', quantity: 2 }])
})

it('keeps the full legacy owner alias separate from a parenthesized bank tab', () => {
  const inventory = new Map([['ruby ring', ['Robin (Main) (Bank · Gear (Raid))', 'Robin (Bank · Other)']]])
  const tasks = farmingList(ringSetup(), inventory, 'Robin (Main)')
  expect(tasks.map((t) => [t.status, t.group])).toEqual([
    ['Owned', 'Robin (Main) (Bank · Gear (Raid))'],
    ['Check', 'Robin (Bank · Other)']
  ])
})

it('matches known ring levels and flags ambiguous legacy ownership in both planner tools', async () => {
  const name = 'Ring of the Stalker'
  const records = [3, 15].map((minLevel) => ({ name, type: 'Ring', minLevel, enchantments: [{ name: 'Strength' }] }))
  const gear = normalizeGearPlannerSources([{ fileName: 'ring.json', records }], [])
  const setup = ringSetup()
  const first = gear.itemsBySlot['First Finger'][0]
  const second = gear.itemsBySlot['Second Finger'][1]
  setup.equipment['First Finger'] = first
  setup.equipment['Second Finger'] = second
  const { inventory } = await importTroveV5([
    new File(
      [
        JSON.stringify({
          Name: 'Hero',
          Inventory: [{ Name: name, MinLevel: '3' }]
        })
      ],
      'hero-inventory.json'
    )
  ])
  const candidates = prepareGearPlannerCandidates([first, second])
  const owned = (stock: TroveSnapshot) =>
    filterGearPlannerCandidates(candidates, {
      inventory: stock,
      ownedOnly: true,
      search: '',
      minimumLevel: 1,
      maximumLevel: 36,
      type: null,
      setName: null
    }).map((c) => c.item.minimumLevel)
  expect(owned(inventory)).toEqual([3])
  expect(farmingList(setup, inventory, 'Hero')).toMatchObject([
    { minimumLevel: 3, status: 'Owned' },
    { minimumLevel: 15, status: 'Farm' }
  ])
  const legacy = new TroveSnapshot()
  legacy.record(name, 'Hero (Bank)', 'Hero', 1, 'BtA')
  expect(owned(legacy)).toEqual([])
  const unresolved = farmingList(setup, legacy, 'Hero')
  expect(unresolved.map(task => [task.status, task.quantity, task.minimumLevel])).toEqual([
    ['Check', 1, undefined], ['Farm', 1, undefined]
  ])
  expect(unresolved[1].uses).toEqual(['First Finger (ML 3)', 'Second Finger (ML 15)'])
  legacy.record(name, 'Hero (Bank)', 'Hero', 1, 'BtA', 15)
  expect(farmingList(setup, legacy, 'Hero')).toMatchObject([
    { status: 'Owned', quantity: 1, minimumLevel: 15 }, { status: 'Check', quantity: 1, minimumLevel: 3 }
  ])
  const twoUnknown = new TroveSnapshot()
  twoUnknown.record(name, 'Hero (Bank)', 'Hero', 2, 'BtA')
  expect(farmingList(setup, twoUnknown, 'Hero')).toMatchObject([{ status: 'Check', quantity: 2 }])
  inventory.record(name, 'Hero (Inventory)', 'Hero', 1, undefined, 15)
  expect(owned(inventory)).toEqual([15, 3])
  expect(farmingList(setup, inventory, 'Hero').every((task) => task.status === 'Owned')).toBe(true)
})

it('credits installed augments only on an available matching host and never as loose stock', async () => {
  const setup = ringSetup()
  const augment = { name: 'Diamond', augmentType: 'Colorless', minLevel: 1, effectsAdded: [], source: {} }
  for (const item of Object.values(setup.equipment)) {
    if (item) setup.slottedAugments = { ...setup.slottedAugments, [item.id]: { 0: augment, 1: augment } }
  }
  const row = {
    Name: 'Ruby Ring',
    Container: 'Equipped',
    MinimumLevel: 1,
    AugmentSlots: [{ Effect: { Name: 'Diamond' } }]
  }
  const file = (name: string, Inventory: unknown[]) =>
    new File([JSON.stringify({ Name: name, Inventory })], name + '-inventory.json')
  const { inventory } = await importTroveV5([
    file('Hero', [row, { ...row, Name: 'Different Ring' }]),
    file('Alt', [{ ...row, Binding: 'BtC' }])
  ])
  expect(inventory.has('diamond')).toBe(false)
  const gems = () => farmingList(setup, inventory, 'Hero', new Set(['diamond'])).map((t) => [t.status, t.quantity])
  expect(gems()).toEqual([
    ['Farm', 3],
    ['Owned', 1]
  ])
  inventory.record('Diamond', 'Shared Bank', '', 1, 'BtA')
  expect(gems()).toEqual([
    ['Collect', 1],
    ['Farm', 2],
    ['Owned', 1]
  ])
})

it('assigns both ring copies together regardless of import order or equipped slot order', () => {
  const gem = (name: string) => ({ name, augmentType: 'Colorless', minLevel: 1, effectsAdded: [], source: {} })
  for (const reverseSlots of [false, true]) {
    const setup = ringSetup()
    const single = { 0: gem('Ruby') }
    const double = { ...single, 1: gem('Sapphire') }
    setup.slottedAugments = {
      'First Finger': reverseSlots ? double : single, 'Second Finger': reverseSlots ? single : double
    }
    for (const reverseStock of [false, true]) {
      const inventory = new TroveSnapshot()
      const copies = [['ruby', 'sapphire'], ['ruby']]
      for (const gems of reverseStock ? copies.reverse() : copies)
        inventory.record('Ruby Ring', 'Shared Bank', '', 1, 'BtA', 1, { installedAugments: gems })
      const tasks = farmingList(setup, inventory, 'Hero')
      expect(tasks.every(task => task.status === 'Collect')).toBe(true)
      expect(tasks.find(task => task.name === 'Ruby')?.quantity).toBe(2)
      expect(tasks.find(task => task.name === 'Sapphire')?.quantity).toBe(1)
    }
  }
})

it.each([false, true])('uses loose stock when choosing between installed gems (reverse %s)', reverse => {
  const setup = ringSetup()
  setup.equipment['Second Finger'] = null
  const gem = (name: string) => ({ name, augmentType: 'Colorless', minLevel: 1, effectsAdded: [], source: {} })
  setup.slottedAugments = { 'First Finger': { 0: gem('Ruby'), 1: gem('Sapphire') } }
  const inventory = new TroveSnapshot()
  for (const name of reverse ? ['Sapphire', 'Ruby'] : ['Ruby', 'Sapphire'])
    inventory.record('Ruby Ring', 'Shared Bank', '', 1, 'BtA', 1, { installedAugments: [name] })
  inventory.record('Ruby', 'Shared Bank', '', 1, 'BtA')
  inventory.record('Sapphire', 'Alt (Inventory)', 'Alt', 1, 'BtC')
  const tasks = farmingList(setup, inventory, 'Hero')
  expect(tasks.every(task => task.status === 'Collect')).toBe(true)
  expect(tasks.find(task => task.name === 'Sapphire')?.notes).toEqual(['Installed in Ruby Ring'])
})

it('reserves a single loose ruby across different host items', () => {
  const setup = ringSetup()
  const second = setup.equipment['Second Finger']
  if (!second) throw new Error('Missing ring fixture')
  setup.equipment['Second Finger'] = { ...second, source: { name: 'Other Ring' } }
  const gem = (name: string) => ({ name, augmentType: 'Colorless', minLevel: 1, effectsAdded: [], source: {} })
  setup.slottedAugments = {
    'First Finger': { 0: gem('Ruby'), 1: gem('Sapphire') }, 'Second Finger': { 0: gem('Ruby') }
  }
  const inv = new TroveSnapshot()
  for (const name of ['Ruby', 'Sapphire']) inv.record('Ruby Ring', 'Shared Bank', '', 1, 'BtA', 1, { installedAugments: [name] })
  inv.record('Other Ring', 'Shared Bank', '', 1, 'BtA', 1, { installedAugments: ['Ruby'] })
  inv.record('Ruby', 'Shared Bank', '', 1, 'BtA')
  expect(farmingList(setup, inv, 'Hero').some(task => task.status === 'Farm')).toBe(false)
})

it('keeps manual farming completion tied to the same-level version that was checked', () => {
  const name = "Epic Treasure Hunter's Spyglass"
  const records = ['Repair', 'Use Magic Device'].map((effect, index) => ({
    name, catalogId: index + 1, minLevel: 20, type: 'Trinket', enchantments: [{ name: effect }]
  }))
  const items = normalizeGearPlannerSources([{ fileName: 'trinket.json', records }], []).itemsBySlot.Trinket
  const setup = createGearPlannerSetup('test', 'Spyglass')
  const key = (index: number) => {
    setup.equipment.Trinket = items[index]
    return farmTaskKey(farmingList(setup, new Map(), 'Hero')[0], 'Hero')
  }
  const completed = new Set([key(0)])
  expect(completed.has(key(1))).toBe(false)
  expect(completed.has(key(0))).toBe(true)
})
