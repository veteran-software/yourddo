import { expect, it } from 'vitest'
import { validateEssenceCraftingDataset } from '../essenceCrafting/data'
import { createEssenceCraftingTestPayload } from '../essenceCrafting/test-fixture'
import { emptyGearCraftingData, gearCraftGroups } from './crafting'
import type { GearPlannerItem, GearPlannerSlot } from './gearPlanner.types'
import { aggregateEffectSummary, collectEquippedEffects } from './effects'
import { adaptItemCategory } from './itemCatalog'
import { normalizeGearPlannerSources } from './normalize'
import { restorePersistedGearPlannerState, serializeGearPlannerState } from './plannerStorage'
import { activeGearPlannerSetup, createDefaultGearPlannerState } from './setups'
import { findSlotReplacements } from './slotUpgrades'
import { importTroveV5, readPendingTroveEquipped } from './troveV5'
import { addTroveLoadouts, resolveTroveLoadouts } from './troveLoadouts'
import { searchUpgradePaths, type PathRequest } from './upgradePaths'

const power = ['Melee Power', 'Ranged Power', 'Spell Power: Universal']
const resistance = ['Physical Resistance Rating', 'Magical Resistance Rating']

function options(slot: GearPlannerSlot, type: string, name = type) {
  const item: GearPlannerItem = {
    id: name,
    slot,
    sourceFile: type.toLowerCase() + '.json',
    minimumLevel: 1,
    source: { type, name }
  }
  return gearCraftGroups(item, emptyGearCraftingData).find(({ system }) => system === 'mythic')?.choices ?? []
}

it.each([
  ...(['Eyes', 'Hands', 'Waist', 'First Finger', 'Second Finger', 'Trinket'] as const).map(
    (slot) => [slot, '', [1, 3], power] as const
  ),
  ...(['Head', 'Neck', 'Cloak', 'Wrists', 'Feet'] as const).map((slot) => [slot, '', [1, 3], resistance] as const),
  ...['Robe', 'Outfit', 'Docent', 'Heavy Armor'].map((type) => ['Armor', type, [2, 4], resistance] as const),
  ...['Buckler', 'Small Shield', 'Large Shield', 'Tower Shield', 'Orb', 'Rune Arm'].map(
    (type) => ['Off Hand', type, [2, 4], resistance] as const
  ),
  ...['Great Sword', 'Handwraps', 'Long Bow'].map((type) => ['Main Hand', type, [2, 4], power] as const),
  ['Off Hand', 'Dagger', [2, 4], power] as const,
  ['Off Hand', 'Weapon (Melee)', [2, 4], power] as const,
  ['Iron Defender Armor', 'Docent', [2, 4], resistance] as const
])('offers the exact ranks and effects for %s %s', (slot, type, ranks, stats) => {
  expect(options(slot, type).map(({ label, effects }) => [label, effects])).toEqual(
    ranks.map((rank) => ['+' + String(rank), stats.map((name) => ({ name, modifier: rank, bonus: 'Mythic' }))])
  )
})

it('limits item-specific rolls to the researched equipment', () => {
  for (const name of ['Echo of The Tome of Strahd', 'Nether Orb']) {
    expect(options('Off Hand', 'Orb', name).map((c) => c.mythicName)).toEqual([
      'Mythic Weapon Boost +2',
      'Mythic Weapon Boost +4'
    ])
  }
  for (const name of [
    'Arcing Sky',
    'Arm of the Archons',
    'Epic Arm of the Archons',
    'Chill of Winter',
    'The Turmoil Within'
  ]) {
    expect(options('Off Hand', 'Rune Arm', name).map((c) => c.mythicName)).toEqual([
      'Mythic Weapon Boost +2',
      'Mythic Weapon Boost +4'
    ])
  }
  expect(options('Off Hand', 'Rune Arm', 'The Disciplinator').map((c) => c.mythicName)).toEqual([
    'Mythic Head Boost +1',
    'Mythic Shield Boost +4'
  ])
  for (const slot of ['Wolf Companion Weapon', 'Iron Defender Weapon'] as const) {
    for (const name of [
      'Thrall of the Fire Temple',
      'Epic Thrall of the Fire Temple',
      'Hound of the Night',
      'Legendary Hound of the Night'
    ]) {
      expect(options(slot, 'Collar', name).map((c) => c.mythicName)).toEqual([
        'Mythic Weapon Boost +2',
        'Mythic Weapon Boost +4'
      ])
    }
    expect(options(slot, 'Collar', 'Acid Breath Module')).toEqual([])
  }
  expect(options('Quiver', 'Quiver')).toEqual([])
})

it.each([
  ['Off Hand', 'Small Shield', 'Horseshoe Crab Shield', 'Weapon', [2, 4], power],
  ['Cloak', 'Cloak', 'Mantle of the Dragonfriend', 'Weapon', [2, 4], power],
  ['Head', 'Helmet', 'Epic Helm of the Red Dragon', 'Shield', [2], resistance],
  ['Hands', 'Gloves', 'Delicate Thimbletips', 'Goggle', [1, 3], power],
  ['Hands', 'Gloves', 'Legendary Delicate Thimbletips', 'Goggle', [1, 3], power]
] as const)('uses the loot-table assignment on %s for %s %s', (slot, type, name, family, ranks, stats) => {
  expect(options(slot, type, name).map(({ mythicName, effects }) => [mythicName, effects])).toEqual(
    ranks.map((rank) => [
      'Mythic ' + family + ' Boost +' + String(rank),
      stats.map((stat) => ({ name: stat, modifier: rank, bonus: 'Mythic' }))
    ])
  )
})

it.each([
  [
    'Machination of Madness',
    'Off Hand',
    'runeArm.json',
    'Rune Arm',
    [
      ['Shield', 2, resistance],
      ['Shield', 4, resistance],
      ['Weapon', 2, power],
      ['Weapon', 4, power]
    ],
    2,
    'Weapon'
  ],
  [
    'Helm of the Mroranon',
    'Head',
    'helmet.json',
    'Helmet',
    [
      ['Head', 1, resistance],
      ['Goggle', 1, power],
      ['Goggle', 3, power]
    ],
    1,
    'Head'
  ]
] as const)(
  'imports and restores each distinct Mythic roll on %s',
  (name, slot, fileName, type, rolls, ambiguousRank, legacyFamily) => {
    const data = normalizeGearPlannerSources([{ fileName, records: [{ name, type }] }], [])
    const load = (upgrade: string) =>
      resolveTroveLoadouts([{ name, character: 'Hero', slots: [slot], upgrades: [upgrade] }], data)
    expect(options(slot, type, name)).toHaveLength(rolls.length)
    for (const [family, rank, stats] of rolls) {
      const boost = 'Mythic ' + family + ' Boost +' + String(rank)
      const result = load(boost)
      expect(result.issues).toEqual([])
      const state = addTroveLoadouts(createDefaultGearPlannerState(), [{ ...result.loadouts[0], id: 'test' }])
      const restored = restorePersistedGearPlannerState(serializeGearPlannerState(state), data)
      expect(restored.issues).toEqual([])
      const crafts = activeGearPlannerSetup(restored.state).equipment[slot]?.crafts
      expect(crafts).toMatchObject([
        {
          label: '+' + String(rank) + ' (' + family + ' Boost)',
          mythicName: boost,
          effects: stats.map((stat) => ({ name: stat, modifier: rank }))
        }
      ])
      if (family === legacyFamily) expect(crafts?.[0].id).toBe(String(rank))
    }
    for (const label of ['Mythic Boost +' + String(ambiguousRank), 'Mythic Weapon Boost +3']) {
      const result = load(label)
      expect(result.issues[0]).toContain('Review upgrade ' + label)
      expect(result.loadouts[0].equipment[slot]?.crafts).toBeUndefined()
    }
  }
)

it.each([
  [1879223807, 'Machination of Madness', 0x70027e75, 'Weapon', 2, power],
  [1879223807, 'Machination of Madness', '0x70027E7A', 'Weapon', 4, power],
  [1879223807, 'Machination of Madness', 0x70027e79, 'Shield', 2, resistance],
  [1879223807, 'Machination of Madness', '0x70027E7E', 'Shield', 4, resistance],
  [1879135591, 'The Disciplinator', 0x70027e7d, 'Head', 1, resistance]
] as const)(
  'resolves the rolled effect on game record %i (%s) from %s',
  async (catalogId, name, effectId, family, rank, stats) => {
    const data = normalizeGearPlannerSources(
      [
        {
          fileName: 'runeArm.json',
          records: [
            { catalogId, name, type: 'Rune Arm' },
            { catalogId: 21, name, type: 'Rune Arm' }
          ]
        }
      ],
      []
    )
    const file = new File(
      [
        JSON.stringify({
          Name: 'Hero',
          Inventory: [
            {
              Name: name,
              WeenieId: catalogId,
              ItemId: 21,
              Container: 'Equipped',
              Effects: [{ EffectId: effectId, Name: 'Mythic Boost +' + String(rank) }]
            }
          ]
        })
      ],
      'hero-inventory.json'
    )
    const { equipped } = await importTroveV5([file])
    const result = resolveTroveLoadouts(readPendingTroveEquipped(JSON.stringify(equipped)), data)
    expect(result.issues).toEqual([])
    const state = addTroveLoadouts(createDefaultGearPlannerState(), [{ ...result.loadouts[0], id: 'test' }])
    const restored = restorePersistedGearPlannerState(serializeGearPlannerState(state), data)
    expect(restored.issues).toEqual([])
    const gear = activeGearPlannerSetup(restored.state).equipment['Off Hand']
    expect(gear?.source.catalogId).toBe(catalogId)
    expect(gear?.crafts).toMatchObject([
      {
        mythicName: 'Mythic ' + family + ' Boost +' + String(rank),
        effects: stats.map((stat) => ({ name: stat, bonus: 'Mythic', modifier: rank }))
      }
    ])
  }
)

it('uses the base record for generated variants and keeps same-name records distinct', () => {
  const data = normalizeGearPlannerSources(
    [
      {
        fileName: 'orb.json',
        records: [
          { catalogId: 101, baseItemId: 1879196752, name: 'Nether Orb', type: 'Orb' },
          { catalogId: 102, name: 'Nether Orb', type: 'Orb' }
        ]
      }
    ],
    []
  )
  const load = (gameItemId: number) =>
    resolveTroveLoadouts(
      [{ gameItemId, name: 'Nether Orb', character: 'Hero', slots: ['Orb'], upgrades: ['Mythic Weapon Boost +4'] }],
      data
    )
  expect(load(1879196752).loadouts[0].equipment['Off Hand']?.crafts?.[0].mythicName).toBe('Mythic Weapon Boost +4')
  expect(load(102).issues[0]).toContain('Review upgrade')
  expect(load(102).loadouts[0].equipment['Off Hand']?.crafts).toBeUndefined()
  expect(load(103).loadouts).toEqual([])
})

it('adds the full Mythic amount to each power across equipped items', () => {
  const data = normalizeGearPlannerSources(
    [
      { fileName: 'cloak.json', records: [{ name: 'Mantle of the Dragonfriend', type: 'Cloak' }] },
      { fileName: 'orb.json', records: [{ name: 'Nether Orb', type: 'Orb', catalogId: 1879196752 }] }
    ],
    []
  )
  const { loadouts, issues } = resolveTroveLoadouts(
    [
      { character: 'Hero', name: 'Mantle of the Dragonfriend', slots: ['Cloak'], upgrades: ['Mythic Weapon Boost +2'] },
      { character: 'Hero', name: 'Nether Orb', slots: ['Orb'], upgrades: ['Mythic Weapon Boost +4'] }
    ],
    data
  )
  expect(issues).toEqual([])
  const summary = aggregateEffectSummary(collectEquippedEffects(loadouts[0].equipment))
  expect(summary).toHaveLength(3)
  for (const name of power) expect(summary).toContainEqual(expect.objectContaining({ name, total: 6 }))
})

it('keeps catalog Mythic rolls out of gear upgrades and restores the roll reported by Trove', () => {
  const name = 'Nether Orb'
  const base = { id: 1, name, itemType: 'Orb', baseStats: { equipSlots: ['Weapon2'] }, iconLayers: [], effects: [] }
  const boost = 'Mythic Weapon Boost +2'
  const sources = adaptItemCategory(
    [
      { ...base, effects: [{ effectId: 3 }] },
      { ...base, id: 2, effects: [{ effectId: 0x70027e75 }] }
    ],
    [
      {
        id: 0x70027e75,
        displayName: 'Mythic Boost +2',
        enchantments: [{ displayName: 'Melee Power', value: 2, bonusType: 'Mythic' }]
      },
      {
        id: 3,
        displayName: 'Melee Power +1',
        enchantments: [{ displayName: 'Melee Power', value: 1, bonusType: 'Enhancement' }]
      }
    ],
    new Map(),
    new Map()
  )
  const data = normalizeGearPlannerSources(sources, [])
  const candidate = data.itemsBySlot['Off Hand'].find(({ source }) => source.catalogId === 2)
  expect(candidate?.source.enchantments).toEqual([])
  const setup = activeGearPlannerSetup(createDefaultGearPlannerState())
  const essence = validateEssenceCraftingDataset(createEssenceCraftingTestPayload())
  const request: PathRequest = {
    kind: 'Stat', objective: 'Melee Power', locked: [], protectedTiers: [], character: ''
  }
  function paths(current: typeof setup) {
    const search = searchUpgradePaths(current, 'Character', data, essence, request, new Map())
    let step = search.next()
    while (!step.done) step = search.next()
    return step.value
  }
  expect(paths(setup)).toMatchObject([{ delta: '+1', setup: { equipment: { 'Off Hand': { source: { catalogId: 1 } } } } }])
  const replacements = [...findSlotReplacements(setup, 'Off Hand', data, essence)].filter(Boolean)
  expect(replacements).toMatchObject([{ item: { source: { catalogId: 1 } } }])

  const result = resolveTroveLoadouts(
    [{ name, character: 'Hero', slots: ['Orb'], upgrades: [boost], effectNames: [boost] }],
    data
  )
  expect(result.issues).toEqual([])
  const equipped = result.loadouts[0].equipment['Off Hand']
  if (!equipped) throw new Error('Expected the Nether Orb in Off Hand')
  expect(equipped.source.catalogId).toBe(2)
  expect(equipped.source.enchantments).toEqual([])
  expect(equipped.crafts).toMatchObject([{ system: 'mythic', mythicName: boost }])
  expect(gearCraftGroups(equipped, data.crafting).find((group) => group.system === 'mythic')?.choices)
    .toContainEqual(expect.objectContaining({ mythicName: boost }))
  const summary = aggregateEffectSummary(collectEquippedEffects(result.loadouts[0].equipment))
  expect(summary).toMatchObject([{ name: 'Melee Power', total: 2 }])
  expect(paths({ ...setup, equipment: result.loadouts[0].equipment })).toMatchObject([
    { delta: '+1', bonusChanges: ['Enhancement — → 1'], losses: [] }
  ])
})
