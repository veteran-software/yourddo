import { importTroveV5, readPendingTroveEquipped } from './troveV5'
import { addTroveLoadouts, resolveTroveLoadouts } from './troveLoadouts'
import { referenceSets } from '../setReference/sets'
import { catalogWeaponTypes, changeClasses, characterAllowsItem, classNames, defaultCharacter } from './character'
import { describe, expect, it, vi } from 'vitest'
import * as datasets from '../../shared/data/loadDataset'
import { loadDinosaurBoneData } from '../dinosaurBone/data'
import { loadIncrediblePotentialData } from '../incrediblePotential/data.ts'
import { getRingUpgrades, validateIncrediblePotentialData } from '../incrediblePotential/incrediblePotential.logic.ts'
import {
  adaptItemCategory,
  adaptItemSetDefinitions,
  craftingAugmentGrantReader,
  effectIndex,
  loadCatalogCurses,
  resolveEffects,
  scopedAugmentReader
} from './itemCatalog'
import {
  InvalidGearPlannerDataError,
  loadGearPlannerData,
  parseGearPlannerAugmentDataset,
  parseGearPlannerItemDataset
} from './data.ts'
import { getGearPlannerBaseAugmentSlots, isCompatibleGearPlannerAugment } from './augments.ts'
import { aggregateEffectSummary, collectEquippedEffects } from './effects.ts'
import { applyGearCraft, gearCraftGroups } from './crafting.ts'
import {
  gearPlannerSlots,
  type GearPlannerData,
  type GearPlannerItem,
  type GearPlannerSourceItem
} from './gearPlanner.types.ts'
import {
  gearPlannerFiligreeId,
  gearPlannerItemId,
  normalizeGearPlannerFiligrees,
  normalizeGearPlannerSources
} from './normalize.ts'
import { createEmptyGearPlannerEquipment } from './planner.ts'
import { restorePersistedGearPlannerState, serializeGearPlannerState } from './plannerStorage.ts'
import { collectActiveSetEffectSources, resolveGearPlannerSetState } from './sets.ts'
import { createDefaultGearPlannerState } from './setups.ts'

const item = (name: string, type?: string): GearPlannerSourceItem => ({
  name,
  ...(type === undefined ? {} : { type }),
  minLevel: '10',
  enchantments: [{ name: 'Strength', modifier: '2', bonus: 'Enhancement' }]
})

const normalize = (fileName: string, records: readonly GearPlannerSourceItem[]) =>
  normalizeGearPlannerSources([{ fileName, records }], [])

async function verifyEquippedTroveBonuses(data: GearPlannerData) {
  const name = 'Sapphire of Good Luck +1'
  const description = 'Drag this augment into a slot to upgrade an item to provide a +1 Luck bonus to Saving Throws and Skill Checks. This augment can go in a Blue, Green, or Purple Augment Slot.'
  const inventory = [
    { Name: "Walking Ancestor's Helmet", WeenieId: 1879280199, Effects: [{ Name: 'Mythic Head Boost +1' }] },
    { Name: 'Windriders', WeenieId: 1879264759, Effects: [{ Name: 'Mythic Boot Boost +1' }] },
    { Name: 'Pendant of the Sky', WeenieId: 1879280159, AugmentSlots: [{ Name: 'Blue Augment Slot', Effect: { Name: name, Description: description } }] }
  ].map(record => ({ ...record, Container: 'Equipped' }))
  const { equipped } = await importTroveV5([new File([JSON.stringify({ Name: 'Hero', Inventory: inventory })], 'hero-inventory.json')])
  const result = resolveTroveLoadouts(readPendingTroveEquipped(JSON.stringify(equipped)), data)
  expect(result.issues).toEqual([])
  const state = addTroveLoadouts(createDefaultGearPlannerState(), [{ ...result.loadouts[0], id: 'test' }])
  const restored = restorePersistedGearPlannerState(serializeGearPlannerState(state), data)
  expect(restored.issues).toEqual([])
  const setup = restored.state.setups.find(s => s.id === restored.state.activeSetupId)
  if (!setup?.equipment.Neck) throw new Error('Missing imported pendant')
  for (const slot of ['Head', 'Feet'] as const) {
    expect(setup.equipment[slot]?.crafts).toMatchObject([{ system: 'mythic', label: '+1', effects: [
      { name: 'Physical Resistance Rating', modifier: 1 }, { name: 'Magical Resistance Rating', modifier: 1 }
    ] }])
  }
  expect(setup.slottedAugments[setup.equipment.Neck.id]?.[0]).toMatchObject({ name, minLevel: 4 })
}

function verifyHeroismUpgrades(data: GearPlannerData) {
  const heroism = data.crafting.heroism
  if (!heroism) throw new Error('Missing Attuned to Heroism package')
  const groups = (gear: GearPlannerItem) =>
    gearCraftGroups(gear, data.crafting).filter(({ system }) => system.startsWith('attuned-to-heroism-'))
  const byId = (id: number) => {
    const gear = data.items.find((candidate) => candidate.source.catalogId === id)
    if (!gear) throw new Error('Missing Attuned to Heroism item ' + String(id))
    return gear
  }
  const recipeIds = new Set<string>()
  function walk(gear: GearPlannerItem, tier = 0) {
    const group = groups(gear)[tier]
    if (!group) return
    for (const { id } of group.choices) {
      const upgraded = applyGearCraft(gear, group, id, data.crafting)
      expect(upgraded, gear.source.name).not.toBe(gear)
      expect(upgraded.crafts?.find((craft) => craft.id === id)?.materials, gear.source.name).toBeDefined()
      recipeIds.add(id)
      walk(upgraded, tier + 1)
    }
  }
  for (const id of heroism.items.keys()) walk(byId(id))
  expect(recipeIds.size).toBe(112)

  const pendant = byId(1879174660)
  expect(groups(pendant)).toHaveLength(1)
  const firstTier = groups(pendant)[0]
  const socketedPendant = applyGearCraft(pendant, firstTier, firstTier.choices[0].id, data.crafting)
  const secondTier = groups(socketedPendant)[1]
  const upgradedPendant = applyGearCraft(socketedPendant, secondTier, secondTier.choices[0].id, data.crafting)
  expect(getGearPlannerBaseAugmentSlots(upgradedPendant).map(({ augmentType }) => augmentType)).toEqual(['Yellow'])

  let twilight = byId(1879161291)
  for (const [tier, id] of ['1879161602', '1879165545', '1879165537', '1879173093'].entries())
    twilight = applyGearCraft(twilight, groups(twilight)[tier], id, data.crafting)
  const state = createDefaultGearPlannerState()
  const equipment = state.setups[0].equipment
  equipment[upgradedPendant.slot] = upgradedPendant
  equipment[twilight.slot] = twilight
  const ordinary = aggregateEffectSummary(collectEquippedEffects(equipment))
  expect(ordinary).toContainEqual(expect.objectContaining({ name: 'Elemental Resistance: Electric', total: 50 }))
  expect(ordinary).toContainEqual(expect.objectContaining({ name: 'Spell Power: Fire', total: 120 }))
  expect(getGearPlannerBaseAugmentSlots(twilight).map(({ augmentType }) => augmentType)).toEqual(['Red'])
  expect(
    resolveGearPlannerSetState(equipment, {}, data.standardSets)
      .sets.flatMap(({ thresholds }) => thresholds)
      .some(({ isActive }) => isActive)
  ).toBe(false)
  const focus = byId(1879160957)
  equipment[focus.slot] = focus
  const active = resolveGearPlannerSetState(equipment, {}, data.standardSets)
  expect(aggregateEffectSummary(collectActiveSetEffectSources(active))).toContainEqual(
    expect.objectContaining({ name: 'Maximum Spell Points', total: 250 })
  )

  const restored = restorePersistedGearPlannerState(serializeGearPlannerState(state), data)
  expect(restored.issues).toEqual([])
  expect(restored.state.setups[0].equipment[twilight.slot]?.crafts).toEqual(twilight.crafts)
  const cleared = applyGearCraft(twilight, groups(twilight)[0], null, data.crafting)
  expect(cleared.crafts).toEqual([])
  expect(getGearPlannerBaseAugmentSlots(cleared)).toEqual([])
  expect(cleared.source.setBonus).toEqual([])
}

describe('Gear Planner data validation', () => {
  it('joins native effect variants and keeps identically named game items distinct in both ring slots', () => {
    const ring = {
      id: 100,
      name: 'Twin Ring',
      itemType: 'Ring',
      type: 'Jewelry',
      minimumLevel: 29,
      baseStats: { equipSlots: ['Finger1', 'Finger2'] },
      iconLayers: [],
      effects: [{ effectId: 1, variant: 'large' }],
      augmentSlots: [{ name: 'Yellow Augment Slot' }],
      equipmentSets: [{ id: 3, name: 'Set A' }]
    }
    const variants = [3, 9].map((value, i) => ({
      variant: i ? 'large' : 'small',
      displayName: 'Strength',
      enchantments: [{ displayName: 'Strength', value, bonusType: 'Enhancement' }]
    }))
    const categories = adaptItemCategory(
      [ring, { ...ring, id: 101, effects: [{ effectId: 1, variant: 'small' }] }],
      [{ id: 1, variants }],
      new Map(),
      new Map()
    )
    const data = normalizeGearPlannerSources(categories, [])
    expect(new Set(data.items.map(({ id }) => id)).size).toBe(4)
    expect(data.itemsBySlot['Second Finger'].map(({ source }) => source.enchantments?.[0].modifier)).toEqual([9, 3])
    expect(data.itemsBySlot['First Finger'][0].source).toMatchObject({
      augments: [{ augmentType: 'Yellow' }],
      setBonus: [{ name: 'Set A' }]
    })
    expect(() => adaptItemCategory([ring], [], new Map(), new Map())).toThrow('Missing effect 1/large')
  })
  it('resolves public augment rows by exact variant and applies only equipped or slotted effects', () => {
    const dice = 'Eldritch Blast: Dice'
    const pact = 'Eldritch Blast: Pact Dice'
    const effects = [
      {
        id: 17,
        variants: [
          {
            variant: 'gem',
            displayedOnClient: false,
            displayName: 'Blast Dice',
            enchantments: [
              { displayName: dice, value: 2, bonusType: 'Artifact' },
              { displayName: 'Callback', value: 1, internal: true },
              { displayName: 'Set marker', value: 1, bonusType: 'Condition' },
              { displayName: pact, value: 1, hidden: true }
            ]
          },
          {
            variant: 'filigree',
            hidden: true,
            displayName: 'Blast Dice',
            enchantments: [{ displayName: pact, value: 8 }]
          }
        ]
      }
    ]
    const read = scopedAugmentReader(effects, [dice, pact])
    const ref = { effectId: 17, variant: 'gem', activation: 'Augment_OnEquipEffects' }
    const resolved = read({ effects: [ref] })
    expect(resolved.presentation).toEqual([
      { name: 'Blast Dice', rows: [{ name: dice, modifier: 2, bonus: 'Artifact' }] }
    ])
    expect(resolved.effectsAdded).toEqual(resolved.presentation[0].rows)
    expect(resolved.searchLabels).toEqual([dice])
    expect(read({ effects: [{ ...ref, activation: 'onHit' }] }).effectsAdded).toEqual([])
    expect(read({ effects: [], description: 'Slotted effect text.' })).toMatchObject({
      fallbackDescription: 'Slotted effect text.',
      effectsAdded: []
    })
    const other = { effects: [{ ...ref, variant: 'filigree' }], description: 'Hidden variant' }
    expect(read(other)).toEqual({ presentation: [], effectsAdded: [], searchLabels: [] })
    expect(resolveEffects(other, 'Filigree', effectIndex(effects, 'augment'), new Map())).toEqual([])
    expect(() => read({ effects: [{ ...ref, variant: 'missing' }] })).toThrow('Missing effect 17/missing')
  })

  it('counts hidden crafting augment grants in equipment totals using the selected variant', () => {
    const grants = craftingAugmentGrantReader([
      {
        id: 17,
        hidden: true,
        variants: [
          { variant: 'other', enchantments: [{ displayName: 'Wisdom', value: 1, bonusType: 'Quality' }] },
          {
            variant: 'upgrade',
            enchantments: [
              { displayName: 'Wisdom', value: 3, bonusType: 'Quality' },
              { property: 'Feat_SneakDiceBonus', value: 2, bonusType: 'Profane' },
              { property: 'setbonus_epicgreensteel_focuscount_air', value: 1 },
              { displayName: 'Armor Class', value: 5, requiresActiveBlocking: true },
              { displayName: 'Spell Penetration', value: null },
              { displayName: 'Strength', value: 8, internal: true }
            ]
          }
        ]
      },
      { id: 18, variants: [{ variant: 'trigger', hidden: true, enchantments: [{ displayName: 'Wisdom', value: 12 }] }] }
    ])
    const ring = normalize('ring.json', [
      { ...item('Ring', 'Ring'), augments: [{ name: 'Upgrade Slot', augmentType: 'Upgrade' }] }
    ]).itemsBySlot['First Finger'][0]
    const equipment = createEmptyGearPlannerEquipment()
    equipment['First Finger'] = ring
    const name = 'Test Upgrade'
    const effectsAdded = grants(
      {
        effects: [
          { effectId: 17, variant: 'upgrade', activation: 'Augment_OnEquipEffects' },
          { effectId: 18, variant: 'trigger', activation: 'onHit' }
        ]
      },
      name
    )
    expect(effectsAdded).toEqual([
      { name: 'Wisdom', modifier: 3, bonus: 'Quality' },
      { name: 'Sneak Attack Dice', modifier: 2, bonus: 'Profane' }
    ])
    const sources = collectEquippedEffects(equipment, {
      [ring.id]: { 0: { name, augmentType: 'Upgrade', minLevel: 1, effectsAdded, source: {} } }
    })
    expect(aggregateEffectSummary(sources)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Wisdom', total: 3 }),
        expect.objectContaining({ name: 'Sneak Attack Dice', total: 2 })
      ])
    )
  })

  it('omits hidden effects and variants without hiding visible siblings', () => {
    const ring = {
      id: 1,
      name: 'Test Ring',
      itemType: 'Ring',
      baseStats: { equipSlots: ['Finger1'] },
      iconLayers: [],
      effects: [
        { effectId: 1, variant: 'visible' },
        { effectId: 1, variant: 'hidden' },
        { effectId: 2, variant: 'child' },
        { effectId: 3 }
      ]
    }
    const effects = [
      {
        id: 1,
        variants: [
          {
            variant: 'visible',
            displayName: 'Visible',
            enchantments: [{ hidden: true, displayName: 'Hidden child', value: 4 }]
          },
          { variant: 'hidden', hidden: true, displayName: 'Hidden variant' }
        ]
      },
      { id: 2, hidden: true, variants: [{ variant: 'child', displayName: 'Hidden parent' }] },
      { id: 3, hidden: true, displayName: 'Hidden effect', enchantments: [{ displayName: 'Hidden stat', value: 1 }] }
    ]
    const [category] = adaptItemCategory([ring], effects, new Map(), new Map())
    expect(category.records[0].enchantments?.map((effect) => effect.name)).toEqual(['Visible'])
  })

  it('suppresses a hidden curse effect and its description fallback while preserving visible siblings', async () => {
    const curse = { name: 'Test curse', description: 'Hidden bonus', drawTableId: 1 }
    const records: Record<string, unknown> = {
      curses: [
        { ...curse, equippedEffectIds: [11] },
        { ...curse, name: 'Mixed curse', equippedEffectIds: [11, 12] },
        { ...curse, name: 'Description only', description: 'Visible description', equippedEffectIds: [] }
      ],
      effects: [
        { id: 11, hidden: true, displayName: 'Hidden bonus' },
        { id: 12, displayName: 'Visible bonus' }
      ],
      'draw-tables': [{ id: 1, name: 'Test table' }]
    }
    const read = vi
      .spyOn(datasets, 'loadDatasetFile')
      .mockImplementation((path) => Promise.resolve(records[path.slice('deck-of-many-curses/'.length, -5)]))
    try {
      const [hidden, mixed, described] = await loadCatalogCurses()
      expect(hidden.enchantments).toEqual([])
      expect(mixed.enchantments.map((effect) => effect.name)).toEqual(['Visible bonus'])
      expect(described.enchantments).toEqual([{ name: 'Description only', notes: 'Visible description' }])
    } finally {
      read.mockRestore()
    }
  })

  it('displays cooldown, regeneration interval and damage reductions from the remaining fraction', () => {
    const helm = {
      id: 1,
      name: 'Test Helm',
      itemType: 'Head',
      baseStats: { equipSlots: ['Head'] },
      iconLayers: [],
      effects: [{ effectId: 2 }]
    }
    const enchantments = [
      { name: 'ActionAgent_CooldownModArray', displayName: 'Skill Cooldown: Bluff', unit: 'multiplier', value: 0.85 },
      {
        name: 'Character_RegenerationIntervalMultiplier_SmiteEvil',
        displayName: 'Smite Evil: Regeneration Rate',
        unit: 'multiplier',
        value: 0.9
      },
      { displayName: 'Other multiplier', unit: 'multiplier', value: 0.856 },
      { displayName: 'Elemental Absorption: Fire', unit: 'multiplier', value: 0.72249997 },
      { displayName: 'Elemental Absorption: Cold', unit: 'multiplier', value: 0.8125 },
      { displayName: 'Elemental Absorption: Acid', unit: 'percent', value: 12.5 },
      { name: 'Effect_SpellCostMultiplier', displayName: 'Spell Point Cost', value: 0.1 },
      { name: 'Combat_MissileChanceToReturn', displayName: 'Returning Chance', value: 1 },
      { name: 'BaseWeaponDamageDiceModifier', displayName: 'Weapon Damage Dice', value: 0.5 }
    ]
    const [category] = adaptItemCategory([helm], [{ id: 2, enchantments }], new Map(), new Map())
    expect(category.records[0].enchantments?.map((stat) => stat.modifier)).toEqual([
      '15%',
      '10%',
      '86%',
      '28%',
      '19%',
      '12%',
      '10%',
      '100%',
      0.5
    ])
  })

  it('reads published signed percentages, fractional points and minor artifact status directly', () => {
    const [category] = adaptItemCategory(
      [
        {
          id: 1,
          name: 'Artifact',
          itemType: 'Trinket',
          isMinorArtifact: true,
          minimumLevel: 34,
          baseStats: { equipSlots: ['Trinket'] },
          iconLayers: [],
          effects: [{ effectId: 2 }]
        }
      ],
      [
        {
          id: 2,
          enchantments: [
            {
              name: 'Effect_SpellCostMultiplier',
              displayName: 'Spell Point Cost',
              unit: 'percent',
              percentBasis: 'relative',
              value: -10
            },
            {
              name: 'Spell_DamageMod_SlashPower',
              displayName: 'Spell Power: Slashing',
              unit: 'points',
              value: 38.799998
            },
            { displayName: 'Returning Chance', name: 'Combat_MissileChanceToReturn', unit: 'percent', value: 100 }
          ]
        }
      ],
      new Map(),
      new Map()
    )
    expect(category.records[0]).toMatchObject({
      artifactType: 'Minor',
      enchantments: [
        { name: 'Spell Point Cost', modifier: '-10%' },
        { name: 'Spell Power: Slashing', modifier: 38, calculationValue: 38.799998 },
        { name: 'Returning Chance', modifier: '100%' }
      ]
    })
  })

  it('reads coefficient spell power in points and preserves equipment percentage penalties', () => {
    const helm = {
      id: 1,
      name: 'Test Helm',
      itemType: 'Head',
      baseStats: { equipSlots: ['Head'] },
      iconLayers: [],
      effects: [{ effectId: 2 }]
    }
    const enchantments = [
      { name: 'Spell_DamageMod_FirePower', displayName: 'Spell Power: Fire', unit: 'coefficient', value: 1.395 },
      {
        name: 'SpellPoints@Agent::m_fEffectScalar',
        displayName: 'Maximum Spell Points',
        unit: 'coefficient',
        value: 0.05,
        operation: 'Subtract'
      }
    ]
    const [category] = adaptItemCategory([helm], [{ id: 2, enchantments }], new Map(), new Map())
    expect(category.records[0].enchantments?.map((stat) => stat.modifier)).toEqual([140, '-5%'])
  })

  it('formats discrepancy amounts like stat bonuses and preserves fractional weapon dice', () => {
    const index = effectIndex([
      {
        id: 21,
        enchantments: [
          {
            name: 'Spell_DamageMod_SlashPower',
            displayName: 'Spell Power: Slashing',
            unit: 'points',
            value: 8.0749996
          },
          { name: 'bonus', displayName: 'Bonus', unit: 'coefficient', value: 0.0875 },
          { name: 'BaseWeaponDamageDiceModifier', displayName: 'Weapon Damage Dice', value: 0.75 }
        ],
        knownDiscrepancies: [
          {
            stat: 'Spell_DamageMod_SlashPower',
            field: 'displayName',
            stated: 9,
            mechanical: 8.0749996,
            unit: 'points'
          },
          { stat: 'bonus', stated: 10, mechanical: 8.75, unit: 'percent' },
          { stat: 'Penalty', stated: -2.9, mechanical: -1.9, unit: 'percent' },
          { stat: 'BaseWeaponDamageDiceModifier', stated: 0.5, mechanical: 0.75 },
          { stat: 'Damage', stated: '15d6', mechanical: '16d6', unit: 'dice' }
        ]
      }
    ])
    expect(index.get('21')?.[0].discrepancyNotes).toEqual([
      'Spell Power: Slashing. The name lists 9. The in-game value is 8.',
      'Bonus. The description lists 10%. The in-game value is 9%.',
      'Penalty. The description lists -2%. The in-game value is -1%.',
      'Weapon Damage Dice. The description lists 0.5. The in-game value is 0.75.',
      'Damage. The description lists 15d6. The in-game value is 16d6.'
    ])
  })

  it('resolves item-set percentages and flat amounts from the published effect IDs', () => {
    const index = effectIndex([
      {
        id: 21,
        enchantments: [
          { displayName: 'Spell Critical Chance: Electric', value: 5, unit: 'percent' },
          { displayName: 'Weapon Damage Dice', value: 0.5 },
          { displayName: 'Spell Power: Electric', value: 25, unit: 'points' }
        ]
      },
      { id: 22, hidden: true, enchantments: [{ displayName: 'Strength', value: 50 }] }
    ])
    const [[, set], [, unresolved]] = adaptItemSetDefinitions(
      [
        {
          id: 1,
          name: 'Set',
          thresholdMode: 'highestOnly',
          thresholds: [
            { pieces: 2, effect: { effectId: 22 }, description: 'Hidden effect' },
            { pieces: 3, effect: { effectId: 21 }, requirement: 'Centered' },
            {
              pieces: 4,
              effect: { effectId: 22 },
              description: '(4) Set: +3 Artifact Strength',
              enchantments: [
                { displayName: 'Strength', value: 3, bonusType: 'Artifact' },
                { displayName: 'Invisible bonus', hidden: true, value: 99 }
              ]
            }
          ]
        },
        { id: 2, name: 'Unresolved', activationStatus: 'unresolved', thresholds: [{ effect: { effectId: 21 } }] }
      ],
      index
    )
    expect(set.thresholdMode).toBe('highestOnly')
    expect(set.thresholds[0].effects).toEqual([])
    expect(set.thresholds[1].requirement).toBe('Centered')
    expect(set.thresholds[1].effects.map((effect) => effect.modifier)).toEqual(['5%', 0.5, 25])
    expect(set.thresholds[2].effects).toEqual([
      { name: 'Strength', modifier: 3, bonus: 'Artifact', notes: '+3 Artifact Strength' }
    ])
    expect(unresolved.thresholds).toEqual([])
  })

  it('keeps only base reforging items in normal browsing while retaining unrelated upgraded records', () => {
    const normalized = normalizeGearPlannerSources(
      [
        {
          fileName: 'dagger.json',
          records: [
            { name: 'Reforged Blade', pageTitle: 'Reforged Blade', minLevel: 10 },
            {
              name: 'Reforged Blade',
              pageTitle: 'Reforged Blade (Nearly Finished Upgraded)',
              minLevel: 10
            },
            { name: 'Other Upgrade', pageTitle: 'Other Upgrade (Upgraded)', minLevel: 10 }
          ]
        }
      ],
      [],
      new Set(['Reforged Blade'])
    )

    expect(new Set(normalized.items.map(({ source }) => source.pageTitle))).toEqual(
      new Set(['Reforged Blade', 'Other Upgrade (Upgraded)'])
    )
  })

  it('accepts current optional item omissions without discarding source metadata', () => {
    const [parsed] = parseGearPlannerItemDataset(
      [
        {
          name: 'Dynamistic Quiver',
          minLevel: '14',
          type: '',
          dropLocations: null,
          enchantments: null
        }
      ],
      'quiver.json'
    )

    expect(parsed).toMatchObject({ name: 'Dynamistic Quiver', type: '', dropLocations: null, enchantments: null })
  })

  it('reports source file, record, and property for malformed records', () => {
    expect(() => parseGearPlannerItemDataset([{ name: '' }], 'goggles.json')).toThrow(
      'goggles.json[0].name: expected non-empty string'
    )
    expect(() => parseGearPlannerItemDataset({ name: 'not an array' }, 'goggles.json')).toThrow(
      'goggles.json: expected array'
    )
    expect(() => parseGearPlannerItemDataset([{ name: 'Broken', augments: [{}] }], 'goggles.json')).toThrow(
      'goggles.json[0].augments[0].augmentType: expected non-empty string'
    )
    expect(() => parseGearPlannerItemDataset([{ name: '' }], 'goggles.json')).toThrow(InvalidGearPlannerDataError)
  })

  it('validates and preserves augment fields used by later selection', () => {
    const [augment] = parseGearPlannerAugmentDataset([
      {
        name: 'Ruby of Strength',
        augmentType: 'Red',
        minLevel: 8,
        effectsAdded: [{ name: 'Strength', modifier: '2', bonus: 'Enhancement' }],
        setBonus: [{ name: 'Example Set' }],
        image: 'ruby'
      }
    ])

    expect(augment).toMatchObject({
      name: 'Ruby of Strength',
      augmentType: 'Red',
      minLevel: 8,
      effectsAdded: [{ name: 'Strength', modifier: '2', bonus: 'Enhancement' }],
      setBonus: [{ name: 'Example Set' }]
    })
    expect(augment.source.image).toBe('ruby')
  })

  it('accepts a blank augmentType from the current dataset', () => {
    const [augment] = parseGearPlannerAugmentDataset([
      { name: 'Green Steel Augment', augmentType: '', minLevel: 26, effectsAdded: [] }
    ])

    expect(augment.augmentType).toBe('')
  })
})

describe('Gear Planner source normalization', () => {
  it('maps standard accessories to their planner slots', () => {
    expect(
      normalize('goggles.json', [item('Keen Goggles', 'Goggles')]).itemsBySlot[gearPlannerSlots.eyes]
    ).toHaveLength(1)
    expect(normalize('helmet.json', [item('Keen Helm', 'Helmet')]).itemsBySlot[gearPlannerSlots.head]).toHaveLength(1)
    expect(
      normalize('trinket.json', [item('Keen Trinket', 'Trinket')]).itemsBySlot[gearPlannerSlots.trinket]
    ).toHaveLength(1)
  })

  it('creates slot-distinct copies for rings and one-handed weapons', () => {
    const ring = item('Ring of Tests', 'Ring')
    const ringData = normalize('ring.json', [ring])
    const first = ringData.itemsBySlot[gearPlannerSlots.firstFinger][0]
    const second = ringData.itemsBySlot[gearPlannerSlots.secondFinger][0]
    expect(first.id).not.toBe(second.id)
    expect(first.source).toBe(ring)
    expect(second.source).toBe(ring)

    const weaponData = normalize('dagger.json', [item('Test Dagger', 'Dagger')])
    expect(weaponData.itemsBySlot[gearPlannerSlots.mainHand]).toHaveLength(1)
    expect(weaponData.itemsBySlot[gearPlannerSlots.offHand]).toHaveLength(1)
  })

  it('keeps two-handed weapons out of Off Hand and maps off-hand special categories', () => {
    const twoHanded = normalize('greatAxe.json', [item('Test Great Axe', 'Great Axe')])
    expect(twoHanded.itemsBySlot[gearPlannerSlots.mainHand]).toHaveLength(1)
    expect(twoHanded.itemsBySlot[gearPlannerSlots.offHand]).toHaveLength(0)

    for (const [fileName, type] of [
      ['buckler.json', 'Buckler'],
      ['orb.json', 'Orb'],
      ['runeArm.json', 'Rune Arm']
    ] as const) {
      expect(normalize(fileName, [item(`Test ${type}`, type)]).itemsBySlot[gearPlannerSlots.offHand]).toHaveLength(1)
    }
  })

  it('preserves legacy armor and quiver loader acceptance', () => {
    const armor = normalize('heavyArmor.json', [item('Plate', 'Heavy Armor'), item('Bad Armor', 'Ring')])
    expect(armor.itemsBySlot[gearPlannerSlots.armor]).toHaveLength(1)
    expect(armor.rejectedItemCount).toBe(1)

    expect(normalize('quiver.json', [item('Bound Quiver', 'bound')]).itemsBySlot[gearPlannerSlots.quiver]).toHaveLength(
      1
    )
    expect(normalize('quiver.json', [item('Bad Quiver', 'Potion')]).itemsBySlot[gearPlannerSlots.quiver]).toHaveLength(
      0
    )
  })

  it('loads pet source records without adding pet UI state', () => {
    const docent = normalize('docent.json', [item('Test Docent', 'Docent')])
    expect(docent.itemsBySlot[gearPlannerSlots.armor]).toHaveLength(1)
    expect(docent.itemsBySlot[gearPlannerSlots.ironDefenderArmor]).toHaveLength(1)
    expect(docent.itemsBySlot[gearPlannerSlots.wolfCompanionArmor]).toHaveLength(1)

    const collar = normalize('collar.json', [item('Kindred Spirit', 'Collar'), item('Pet Fang', 'Collar')])
    expect(collar.itemsBySlot[gearPlannerSlots.ironDefenderArmor]).toHaveLength(1)
    expect(collar.itemsBySlot[gearPlannerSlots.wolfCompanionArmor]).toHaveLength(1)
    expect(collar.itemsBySlot[gearPlannerSlots.ironDefenderWeapon]).toHaveLength(1)
    expect(collar.itemsBySlot[gearPlannerSlots.wolfCompanionWeapon]).toHaveLength(1)
  })

  it('creates stable IDs without mutating raw source records', () => {
    const source = item('Stable Ring', 'Ring')
    const before = structuredClone(source)
    const first = normalize('ring.json', [source])
    const second = normalize('ring.json', [source])

    expect(first.items.map(({ id }) => id)).toEqual(second.items.map(({ id }) => id))
    expect(source).toEqual(before)
    expect(gearPlannerItemId('ring.json', source, gearPlannerSlots.firstFinger)).toContain('First%20Finger')
  })

  it('uses page title rather than duplicate display names for filigree identity', () => {
    const first: GearPlannerSourceItem = { name: 'Duplicated name', pageTitle: 'First source page', grouping: 'Set A' }
    const second: GearPlannerSourceItem = {
      name: 'Duplicated name',
      pageTitle: 'Second source page',
      grouping: 'Set A'
    }
    expect(gearPlannerFiligreeId(first)).not.toBe(gearPlannerFiligreeId(second))
    expect(normalizeGearPlannerFiligrees([first, second]).map(({ id }) => id)).toEqual([
      gearPlannerFiligreeId(first),
      gearPlannerFiligreeId(second)
    ])
  })
})

describe('Gear Planner production CDN validation', () => {
  it.runIf(import.meta.env.VITE_GEAR_PLANNER_CDN === '1')('loads and validates current CDN data', async () => {
    const requested: string[] = []
    const nativeFetch = globalThis.fetch
    vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) => {
      const requestedUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const url = requestedUrl.replace('/data-cdn/', 'https://cdn.yourddo.com/')
      requested.push(url)
      return nativeFetch(url, init)
    })
    try {
      const [data, rings] = await Promise.all([loadGearPlannerData(), loadIncrediblePotentialData()])
      const might = referenceSets(data).find(set => set.name === "Slave Lord's Might")
      for (const name of ["Executioner's Helm", 'Hardened Hide Helm']) {
        const member = might?.members.find(piece => piece.name === name && piece.level === 8)
        expect(member?.sources).toContain('Head · Slave Lords set')
      }
      const fingers = data.itemsBySlot.Hands.find(({ source }) => source.catalogId === 1879289119)
      if (!fingers) throw new Error("Missing Liar's Fingers")
      const equipped = collectEquippedEffects({ ...createEmptyGearPlannerEquipment(), Hands: fingers })
      expect(aggregateEffectSummary(equipped)).toContainEqual(expect.objectContaining({ name: 'Skill: Bluff', total: 12 }))
      expect(equipped.flatMap(({ effect }) => effect.procLines ?? [])).toContain('10% chance to inflict Bluffed for 4 seconds')
      await verifyEquippedTroveBonuses(data)
      for (const [slot, name, rolls] of [
        ['Off Hand', 'Machination of Madness', ['Shield Boost +2', 'Shield Boost +4', 'Weapon Boost +2', 'Weapon Boost +4']],
        ['Head', 'Helm of the Mroranon', ['Head Boost +1', 'Goggle Boost +1', 'Goggle Boost +3']],
        ['Head', 'Epic Helm of the Red Dragon', ['Shield Boost +2']],
        ['Hands', 'Delicate Thimbletips', ['Goggle Boost +1', 'Goggle Boost +3']],
        ['Hands', 'Legendary Delicate Thimbletips', ['Goggle Boost +1', 'Goggle Boost +3']],
        ['Cloak', 'Mantle of the Dragonfriend', ['Weapon Boost +2', 'Weapon Boost +4']],
        ['Off Hand', 'The Disciplinator', ['Head Boost +1', 'Shield Boost +4']],
        ['Off Hand', 'Echo of The Tome of Strahd', ['Weapon Boost +2', 'Weapon Boost +4']],
        ['Wolf Companion Weapon', 'Hound of the Night', ['Weapon Boost +2', 'Weapon Boost +4']]
      ] as const) {
        const gear = data.itemsBySlot[slot].find((entry) => entry.source.name === name)
        if (!gear) throw new Error('Missing ' + name)
        const boost = gearCraftGroups(gear, data.crafting).find((group) => group.system === 'mythic')
        expect(boost?.choices.map((choice) => choice.mythicName), name).toEqual(rolls.map((roll) => 'Mythic ' + roll))
      }
      const weaponRolls = ['Mythic Weapon Boost +2', 'Mythic Weapon Boost +4']
      for (const [ids, expected] of [
        [[1879196752, 1879240663, 1879135600, 1879166872, 1879135603, 1879166873, 1879135593, 1879166874,
          1879213510, 1879213509, 1879211917, 1879211916, 1879242008, 1879242009], weaponRolls],
        [[1879223807], ['Mythic Shield Boost +2', 'Mythic Shield Boost +4', ...weaponRolls]],
        [[1879135591], ['Mythic Head Boost +1', 'Mythic Shield Boost +4']]
      ] as const) {
        for (const id of ids) {
          const gear = data.items.find(({ source }) => source.catalogId === id)
          if (!gear) throw new Error('Missing verified Mythic item ' + String(id))
          const boost = gearCraftGroups(gear, data.crafting).find(({ system }) => system === 'mythic')
          expect(boost?.choices.map(({ mythicName }) => mythicName), gear.source.name).toEqual(expected)
        }
      }
      const crabShields = data.itemsBySlot['Off Hand'].filter((entry) => entry.source.name === 'Horseshoe Crab Shield')
      expect(crabShields.map((entry) => entry.minimumLevel).sort((a, b) => a - b)).toEqual([7, 26])
      for (const shield of crabShields) {
        const boost = gearCraftGroups(shield, data.crafting).find((group) => group.system === 'mythic')
        expect(boost?.choices.map((choice) => choice.mythicName)).toEqual(['Mythic Weapon Boost +2', 'Mythic Weapon Boost +4'])
      }
      verifyHeroismUpgrades(data)
      const dinosaur = await loadDinosaurBoneData()
      expect(dinosaur.items.some(({ setBonus }) => setBonus?.length)).toBe(true)
      expect(dinosaur.dinosaurAugments.filter(({ setBonus }) => setBonus?.length).length).toBeGreaterThanOrEqual(6)
      expect(requested.some((url) => url.endsWith('/items/augments/sets.json'))).toBe(false)
      const paleBlue = data.items.find(({ source }) => source.catalogId === 1879068176)
      const lavender = data.items.find(({ source }) => source.catalogId === 1879068157)
      const rahl = data.items.find(({ source }) => source.catalogId === 1879103704)
      if (!paleBlue || !lavender || !rahl) throw new Error('Missing Suppressed Power base items')
      const paleBlueUpgrade = data.suppressedPowerUpgrades?.get(paleBlue.id)?.[0]
      expect(paleBlueUpgrade?.source).toMatchObject({
        name: 'Pale Blue Ioun Stone (Unsuppressed)',
        minLevel: 5,
        suppressedPowerRecipeId: 1879108307,
        suppressedPowerMaterials: [{ name: 'Crystal Disc of Dreams', quantity: 1 }]
      })
      expect(paleBlueUpgrade?.source.enchantments).toContainEqual(
        expect.objectContaining({ name: 'Strength', modifier: 6 })
      )
      expect(paleBlueUpgrade?.source.enchantments).not.toContainEqual(
        expect.objectContaining({ name: 'Suppressed Power' })
      )
      expect(data.suppressedPowerUpgrades?.get(lavender.id)?.[0]?.source.catalogId).toBe(1879108324)
      expect(data.suppressedPowerUpgrades?.get(rahl.id)).toHaveLength(5)
      const upgradeResults = new Set(
        [...(data.suppressedPowerUpgrades?.values() ?? [])].flatMap((choices) => choices.map(({ source }) => source))
      )
      expect(upgradeResults.size).toBe(24)
      expect(
        data.suppressedPowerUpgrades?.get(rahl.id)?.find(({ source }) => source.suppressedPowerRecipeId === 1879103833)
          ?.source.enchantments
      ).toContainEqual(expect.objectContaining({ name: 'Shocking Burst' }))
      expect(requested.some((url) => url.endsWith('/suppressed-power/items.json'))).toBe(false)
      for (const [input, output] of [
        [1879110202, 1879110200],
        [1879110212, 1879110213],
        [1879110221, 1879110222],
        [1879110224, 1879110220]
      ]) {
        const current = data.items.find(({ source }) => source.catalogId === input)
        if (!current) throw new Error('Missing Dampened item ' + String(input))
        expect(data.dampenedUpgrades?.get(current.id)).toMatchObject({
          slot: current.slot,
          source: { catalogId: output }
        })
      }
      for (const [augmentName, minLevel, name, bonus, total] of [
        ['Melancholic: Wisdom', 34, 'Wisdom', 'Enhancement', 15],
        ['Bronzescale', 31, 'Skill: Hide', 'Enhancement', 5],
        [
          'Green Steel Augment (Equipment, Tier 1, air dominion ethereal)',
          26,
          'Spell Critical Damage: Electric',
          'Enhancement',
          20
        ]
      ] as const) {
        const augment = data.augments.find((entry) => entry.name === augmentName && entry.minLevel === minLevel)
        if (!augment) throw new Error('Missing upgrade ' + augmentName)
        const host = data.items.find(
          (entry) =>
            !entry.source.enchantments?.some((effect) => effect.name === name) &&
            getGearPlannerBaseAugmentSlots(entry).some((socket) => isCompatibleGearPlannerAugment(socket, augment))
        )
        if (!host) throw new Error('Missing compatible gear for ' + augmentName)
        const socket = getGearPlannerBaseAugmentSlots(host).findIndex((slot) =>
          isCompatibleGearPlannerAugment(slot, augment)
        )
        const gear = createEmptyGearPlannerEquipment()
        gear[host.slot] = host
        const sources = collectEquippedEffects(gear, { [host.id]: { [socket]: augment } })
        const grant = sources.find(
          (source) => source.category === 'augment' && source.augmentName === augmentName && source.effect.name === name
        )
        expect(grant?.effect.bonus, augmentName).toBe(bonus)
        expect(aggregateEffectSummary(sources), augmentName).toContainEqual(expect.objectContaining({ name, total }))
      }
      validateIncrediblePotentialData(rings)
      expect(rings.rings).toHaveLength(32)
      expect(rings.rings.filter(({ setName }) => setName)).toHaveLength(32)
      expect(rings.rings.find(({ name }) => name === "Kormor's Ring")).toMatchObject({ setName: 'Wild Mage' })
      expect(getRingUpgrades(rings.recipes)).toHaveLength(36)
      expect(
        requested.filter((url) =>
          /\/(?:gear-planner|master)\/|\/manual\/(?:deckOfManyCurses|itemSets\.)|\/items\/augments\/sets\.json|\/item-sets\/setBonusIndex\.json/.test(
            url
          )
        )
      ).toEqual([])
      for (const path of [
        'items/manifest.json',
        'items/augments/standard.json',
        'items/augments/filigrees.json',
        'item-sets/manifest.json',
        'item-sets/item-sets.json',
        'item-sets/filigree-sets.json',
        'item-sets/effects.json',
        'deck-of-many-curses/curses.json'
      ])
        expect(requested.some((url) => url.endsWith('/' + path))).toBe(true)
      expect(requested.filter((url) => url.endsWith('/item-sets/manifest.json'))).toHaveLength(1)
      expect(data.standardSets?.get('Echoes of the Waking Ancestors')).toBeDefined()
      expect(data.standardSets?.get(68)?.thresholds[0].effects).toContainEqual(
        expect.objectContaining({ name: 'Melee Power', modifier: 5 })
      )
      expect(data.standardSets?.get(69)?.thresholds[0].effects).toContainEqual(
        expect.objectContaining({ name: 'Melee Power', modifier: 10 })
      )
      expect(data.curses.find((c) => c.name === 'Curse of Major Spellwork')?.enchantments).toContainEqual(
        expect.objectContaining({ name: 'Spell Power: Universal', modifier: 10 })
      )
      for (const [name, pieces, stat, modifier] of [
        ['Celerity', 2, 'Doubleshot', '2%'],
        ['The Enlightened Step', 5, 'Doublestrike', '5%'],
        ['Dreadbringer', 5, 'Fortification Bypass', '20%']
      ] as const) {
        expect(
          data.filigreeSetDefinitionByName.get(name)?.thresholds.find((tier) => tier.threshold === pieces)?.effects,
          name
        ).toContainEqual(expect.objectContaining({ name: stat, modifier }))
      }
      const winter = 'Eminence of Winter'
      const winterPieces = Map.groupBy(
        data.items.filter(({ source }) => source.setBonus?.some(({ name }) => name === winter)),
        ({ slot }) => slot
      )
      expect(winterPieces.size).toBeGreaterThanOrEqual(5)
      const equipment = createEmptyGearPlannerEquipment()
      const winterStats = [
        ['Physical Resistance Rating', 30],
        ['Healing Amplification: Positive', 30],
        ['Maximum Hit Points', 10],
        ['Melee Threat', 100]
      ] as const
      for (const [i, [slot, [piece]]] of [...winterPieces].slice(0, 5).entries()) {
        equipment[slot] = piece
        const setState = resolveGearPlannerSetState(equipment, {}, data.standardSets)
        const stats = aggregateEffectSummary(collectActiveSetEffectSources(setState))
        expect(stats).toHaveLength(i === 0 ? 0 : i === 1 ? 1 : i + 2)
        for (const [name, total] of winterStats.slice(0, i)) {
          expect(stats).toContainEqual(expect.objectContaining({ name, total }))
        }
      }
      for (const [setName, pieces, name, modifier] of [
        ['Paragon Guard', 3, 'Armor Class', '15%'],
        ['Dread Stalker', 3, 'Melee Power', 15],
        ['Dread Stalker', 3, 'Damage vs. Helpless', '15%']
      ] as const) {
        const set = data.filigreeSetDefinitionByName.get(setName) ?? data.standardSets?.get(setName)
        expect(set?.thresholds.find((t) => t.threshold === pieces)?.effects, setName).toContainEqual(
          expect.objectContaining({ name, modifier })
        )
      }
      expect(data.curses.find((c) => c.name === "Curse of Weapon's Touch")?.enchantments).toContainEqual(
        expect.objectContaining({ name: 'Doublestrike', modifier: '2%' })
      )
      const truthfulBlow = data.augments.find((augment) => augment.name === 'Set Augment: Truthful Blow')
      expect(truthfulBlow?.discrepancyNotes).toEqual([
        'Truthful Blow (3-piece): Fortification Bypass. The description lists 15%. The in-game value is 30%.'
      ])
      const card = data.items.find(({ source }) => source.name === 'Legendary Library Card')
      const cooldowns = card?.source.enchantments?.filter((effect) => effect.name.startsWith('Skill Cooldown:'))
      expect(cooldowns?.map((effect) => effect.modifier)).toEqual(Array(6).fill('15%'))
      const weaponTypes = catalogWeaponTypes(data)
      for (const className of classNames) {
        const character = changeClasses(defaultCharacter(), [className], weaponTypes)
        for (const type of character.weapons) {
          expect(
            data.itemsBySlot['Main Hand'].some(
              (candidate) => candidate.source.type === type && characterAllowsItem(character, candidate)
            ),
            className + ' / ' + type
          ).toBe(true)
        }
      }
      expect(changeClasses(defaultCharacter(), ['Bard'], weaponTypes).weapons).toContain('Long Sword')
      expect(changeClasses(defaultCharacter(), ['Monk'], weaponTypes).weapons).toContain('Hand Axe')
      const filigreeNameCounts = new Map<string, number>()
      for (const { name } of data.filigrees) filigreeNameCounts.set(name, (filigreeNameCounts.get(name) ?? 0) + 1)
      const duplicateFiligreeDisplayNameGroups = [...filigreeNameCounts.values()].filter((count) => count > 1).length
      const duplicateFiligreeDisplayNameRecords = [...filigreeNameCounts.values()].reduce(
        (total, count) => total + Math.max(0, count - 1),
        0
      )
      console.info(
        JSON.stringify({
          sources: data.sourceDatasets.map(({ fileName, records }) => [fileName, records.length]),
          slots: Object.entries(data.itemsBySlot).map(([slot, items]) => [slot, items.length]),
          rawItemCount: data.rawItemCount,
          normalizedItemCount: data.normalizedItemCount,
          rejectedItemCount: data.rejectedItemCount,
          augmentCount: data.augments.length,
          filigreeCount: data.filigrees.length,
          distinctFiligreeIds: new Set(data.filigrees.map(({ id }) => id)).size,
          duplicateFiligreeDisplayNameGroups,
          duplicateFiligreeDisplayNameRecords,
          filigreeSetDefinitionCount: data.filigreeSetDefinitions.length,
          filigreeSetNames: data.filigreeSetDefinitions.length,
          unresolvedFiligreeSetNames: [
            ...new Set(
              data.filigrees.flatMap(({ grouping }) =>
                (grouping ?? '')
                  .split('/')
                  .map((name) => name.trim())
                  .filter(Boolean)
              )
            )
          ].filter((name) => !data.filigreeSetDefinitionByName.has(name)),
          examples: {
            sentient: data.items.find(({ source, minimumLevel }) => source.type === 'Dagger' && minimumLevel >= 20)
              ?.source.name,
            minorArtifact: data.items.find(({ source }) => (source.artifactType?.trim().length ?? 0) > 0)?.source.name,
            directEffect: data.filigrees.find(({ source }) => (source.enchantments?.length ?? 0) > 0)?.name,
            grouped: data.filigrees.find(({ grouping }) => grouping)?.name,
            thresholds: data.filigreeSetDefinitions[0]?.thresholds.map(({ threshold }) => threshold)
          }
        })
      )
      expect(data.items).toHaveLength(data.normalizedItemCount)
      expect(new Set(data.items.map(({ id }) => id)).size).toBe(data.items.length)
      expect(
        data.sourceDatasets.every(({ records }) =>
          records.every(
            ({ catalogId, suppressedPowerRecipeId }) =>
              Number.isSafeInteger(catalogId) || Number.isSafeInteger(suppressedPowerRecipeId)
          )
        )
      ).toBe(true)
      expect(data.filigrees.length).toBeGreaterThan(0)
      expect(
        data.filigrees.find(({ name }) => name === 'Eye of the Beholder: Charisma (Rare)')?.source.enchantments
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Charisma', modifier: 1 }),
          expect.objectContaining({ name: 'Magical Resistance Rating', modifier: 2 })
        ])
      )
      expect(new Set(data.filigrees.map(({ id }) => id)).size).toBe(data.filigrees.length)
      expect(data.filigreeSetDefinitions.length).toBeGreaterThan(0)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
