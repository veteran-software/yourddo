import { getEssenceCraftedGearPlannerItems } from './essenceCrafting'
import { combinedLoadoutEffects } from './importedCharacter'
import { percentModifier } from './effectAmounts'
import { comparisonRows, statValue } from './loadoutComparison'
import { describe, expect, it } from 'vitest'
import {
  aggregateEffectSummary,
  collectEquippedEffects,
  conflictEligibleEffectSources,
  normalizeBonusType,
  parseEffectModifier,
  previewPotentialEffectConflict,
  resolveEffectConflicts
} from './effects.ts'
import {
  type GearPlannerAugment,
  type GearPlannerCurse,
  type GearPlannerFiligree,
  type GearPlannerItem,
  gearPlannerSlots
} from './gearPlanner.types.ts'
import {
  createEmptyGearPlannerEquipment,
  createEmptyGearPlannerSelectionState,
  equipGearPlannerItem,
  equipGearPlannerItemInSelection,
  type GearPlannerCharacterSlot,
  setGearPlannerSlottedAugment,
  setGearPlannerSlottedCurse,
  setGearPlannerSlottedFiligree,
  setGearPlannerUnlockedFiligreeSlots
} from './planner.ts'

const item = (
  id: string,
  slot: GearPlannerCharacterSlot,
  name: string,
  enchantments: GearPlannerItem['source']['enchantments'],
  augments?: GearPlannerItem['source']['augments']
): GearPlannerItem => ({
  id,
  slot,
  sourceFile: 'test.json',
  minimumLevel: 1,
  source: { name, enchantments, augments }
})

const equipped = (...items: readonly GearPlannerItem[]) =>
  items.reduce(
    (equipment, plannerItem) =>
      equipGearPlannerItem(equipment, plannerItem.slot as GearPlannerCharacterSlot, plannerItem),
    createEmptyGearPlannerEquipment()
  )

const augment = (
  name: string,
  augmentType: string,
  effectsAdded: GearPlannerAugment['effectsAdded']
): GearPlannerAugment => ({
  name,
  augmentType,
  minLevel: 1,
  effectsAdded,
  source: { name, augmentType, minLevel: 1, effectsAdded }
})

const curse = (name: string, enchantments: GearPlannerCurse['enchantments']): GearPlannerCurse => ({
  id: name,
  name,
  type: 'Common',
  enchantments,
  source: { name, type: 'Common', enchantments }
})

describe('Gear Planner equipped effect sources', () => {
  it('counts a melee-only augment bonus only for a compatible equipped socket and attack form', () => {
    const head = item('head', 'Head', 'Test Helm', [], [{ augmentType: 'Sun', slotTypes: ['Sun'] }])
    const bow = item('bow', 'Main Hand', 'Test Bow', [])
    bow.source.type = 'Long Bow'
    const gem = {
      ...augment('Solar Gem', 'Sun', [{ name: 'Jaws of Doom DC', modifier: 2, attackForms: ['melee'] }]),
      slotTypes: ['Sun'],
      presentation: []
    }
    const slots = { head: { 0: gem } }
    expect(collectEquippedEffects(equipped(head), slots)).toHaveLength(1)
    expect(collectEquippedEffects(equipped(head, bow), slots)).toEqual([])
    for (const weapon of getEssenceCraftedGearPlannerItems('Main Hand', 1)) {
      const loadout = equipped(head, weapon)
      const isMelee = weapon.essenceCrafting?.kind === 'weapon-melee'
      expect(collectEquippedEffects(loadout, slots)).toHaveLength(isMelee ? 1 : 0)
      const rangedGem = { ...gem, effectsAdded: [{ name: 'Ranged DC', modifier: 2, attackForms: ['ranged'] }] }
      expect(collectEquippedEffects(loadout, { head: { 0: rangedGem } })).toHaveLength(isMelee ? 0 : 1)
    }
    expect(collectEquippedEffects(equipped(head), { head: { 0: { ...gem, slotTypes: ['Moon'] } } })).toEqual([])
  })

  it('collects base effects with item and slot provenance and removes cleared items', () => {
    const head = item('head', gearPlannerSlots.head, 'Test Helm', [
      { name: 'Strength', modifier: '+10', bonus: 'Enhancement' },
      { name: 'Nearly Finished' }
    ])
    const ring = item('ring', gearPlannerSlots.firstFinger, 'Test Ring', [{ name: 'Resistance', modifier: '5' }])
    const selection = equipped(head, ring)

    expect(collectEquippedEffects(selection)).toMatchObject([
      { itemId: 'head', itemName: 'Test Helm', slot: 'Head', category: 'equipped-item', effect: { name: 'Strength' } },
      { itemId: 'ring', itemName: 'Test Ring', slot: 'First Finger', effect: { name: 'Resistance' } }
    ])
    expect(collectEquippedEffects(selection)).toHaveLength(2)
    expect(collectEquippedEffects(equipGearPlannerItem(selection, gearPlannerSlots.head, null))).toHaveLength(1)
  })
})

describe('legacy effect normalization and parsing', () => {
  it('normalizes named, absent, empty, and numeric bonus values', () => {
    expect(normalizeBonusType('Enhancement')).toBe('enhancement')
    expect(normalizeBonusType(undefined)).toBe('no type')
    expect(normalizeBonusType('')).toBe('no type')
    expect(normalizeBonusType(123)).toBe('no type')
    expect(normalizeBonusType('123')).toBe('no type')
  })

  it('preserves legacy modifier comparison parsing', () => {
    expect(parseEffectModifier(12)).toBe(12)
    expect(parseEffectModifier('12')).toBe(12)
    expect(parseEffectModifier('+14%')).toBe(14)
    expect(parseEffectModifier('2[W]')).toBe(2)
    expect(parseEffectModifier('4d10')).toBe(4)
    expect(parseEffectModifier(undefined)).toBe(0)
    expect(parseEffectModifier('Active')).toBe(0)
  })
})

describe('legacy effect summary and conflicts', () => {
  it('applies the strongest typed penalty separately from the strongest bonus with or without an imported build', () => {
    const gear = equipped(item('neck', 'Neck', 'Threat modifiers', [22, -20, -5].map(modifier => ({
      name: 'Ranged Threat', bonus: 'Enhancement', modifier: String(modifier) + '%'
    }))))
    const sources = collectEquippedEffects(gear)
    const character = { name: 'Wizard', classes: 'Wizard 1', level: 1, trainedLevel: 1, sourceId: 1, modifiers: [], abilityModifiers: [], skipped: 0 }
    for (const build of [undefined, character]) {
      expect(aggregateEffectSummary(combinedLoadoutEffects(sources, build, gear, 'Character'))[0].total).toBe(2)
    }
    expect(resolveEffectConflicts(sources).conflicts.map(group => group.entries.map(e => e.isEffective))).toEqual([[true, false]])
  })

  it('stacks fractional percentages before display and compares the displayed totals', () => {
    const effect = { name: 'Melee Threat', ...percentModifier(15.8) }
    const head = item('head', gearPlannerSlots.head, 'Helm', [{ ...effect, bonus: 'Enhancement' }])
    const ring = item('ring', gearPlannerSlots.firstFinger, 'Ring', [{ ...effect, bonus: 'Insight' }])
    const before = statValue(aggregateEffectSummary(collectEquippedEffects(equipped(head)))[0])
    const after = statValue(aggregateEffectSummary(collectEquippedEffects(equipped(head, ring)))[0])
    expect(effect.modifier).toBe('15%')
    expect(before).toMatchObject({ text: '15%', amount: 15.8 })
    expect(after).toMatchObject({ text: '31%', amount: 31.6 })
    expect(comparisonRows(new Map([['Threat', before]]), new Map([['Threat', after]]))[0].delta).toBe('+16%')
    expect(percentModifier(14.000000000000002).modifier).toBe('14%')
    expect(percentModifier(-15.8).modifier).toBe('-15%')
  })

  it('keeps highest same-name typed bonus effective and marks lower source conflicting', () => {
    const sources = collectEquippedEffects(
      equipped(
        item('head', gearPlannerSlots.head, 'Ten Helm', [{ name: 'Strength', modifier: '+10', bonus: 'Enhancement' }]),
        item('ring', gearPlannerSlots.firstFinger, 'Twelve Ring', [
          { name: 'Strength', modifier: '+12', bonus: 'Enhancement' }
        ])
      )
    )
    const summary = aggregateEffectSummary(sources)[0]
    const conflicts = resolveEffectConflicts(sources)

    expect(summary.groups[0].effectiveValue).toBe(12)
    expect(summary.groups[0].entries.map(({ isEffective }) => isEffective)).toEqual([false, true])
    expect(conflicts.conflicts[0].entries.map(({ isEffective }) => isEffective)).toEqual([false, true])
  })

  it('keeps bonus types independent and uses legacy display aggregate total', () => {
    const summary = aggregateEffectSummary(
      collectEquippedEffects(
        equipped(
          item('head', gearPlannerSlots.head, 'Helm', [{ name: 'Strength', modifier: '+10', bonus: 'Enhancement' }]),
          item('ring', gearPlannerSlots.firstFinger, 'Ring', [{ name: 'Strength', modifier: '+5', bonus: 'Insight' }])
        )
      )
    )[0]

    expect(summary.total).toBe(15)
    expect(summary.groups.map(({ bonusType }) => bonusType)).toEqual(['enhancement', 'insight'])
  })

  it('keeps tied typed effects effective', () => {
    const sources = collectEquippedEffects(
      equipped(
        item('head', gearPlannerSlots.head, 'Helm', [{ name: 'Strength', modifier: '10', bonus: 'Enhancement' }]),
        item('ring', gearPlannerSlots.firstFinger, 'Ring', [{ name: 'Strength', modifier: '10', bonus: 'Enhancement' }])
      )
    )

    expect(resolveEffectConflicts(sources).conflicts[0].entries.every(({ isEffective }) => isEffective)).toBe(true)
  })

  it('keeps no-type entries out of conflicts while preserving their legacy summary maximum', () => {
    const sources = collectEquippedEffects(
      equipped(
        item('head', gearPlannerSlots.head, 'Helm', [{ name: 'Resistance', modifier: '3' }]),
        item('ring', gearPlannerSlots.firstFinger, 'Ring', [{ name: 'Resistance', modifier: '5', bonus: '' }])
      )
    )

    expect(aggregateEffectSummary(sources)[0].groups[0].effectiveValue).toBe(5)
    expect(resolveEffectConflicts(sources).conflicts).toEqual([])
  })

  it('keeps legacy base enhancement-bonus placeholders out of conflict resolution', () => {
    const sources = collectEquippedEffects(
      equipped(
        item('head', gearPlannerSlots.head, 'Helm', [
          { name: 'Enhancement Bonus', modifier: '3', bonus: 'Enhancement' }
        ]),
        item('ring', gearPlannerSlots.firstFinger, 'Ring', [
          { name: 'Enhancement Bonus', modifier: '5', bonus: 'Enhancement' }
        ])
      )
    )

    expect(aggregateEffectSummary(sources)[0].groups[0].effectiveValue).toBe(5)
    expect(resolveEffectConflicts(sources).conflicts).toEqual([])
  })

  it('sums Reaper and Mythic bonuses while treating both as non-conflicting', () => {
    const sources = collectEquippedEffects(
      equipped(
        item('head', gearPlannerSlots.head, 'Helm', [
          { name: 'Melee Power', modifier: '3', bonus: 'Reaper' },
          { name: 'Spell Power', modifier: '2', bonus: 'Mythic' }
        ]),
        item('ring', gearPlannerSlots.firstFinger, 'Ring', [
          { name: 'Melee Power', modifier: '4', bonus: 'Reaper' },
          { name: 'Spell Power', modifier: '5', bonus: 'Mythic' }
        ])
      )
    )
    const summary = aggregateEffectSummary(sources)

    expect(summary.find(({ name }) => name === 'Melee Power')?.groups[0].effectiveValue).toBe(7)
    expect(summary.find(({ name }) => name === 'Spell Power')?.groups[0].effectiveValue).toBe(7)
    expect(resolveEffectConflicts(sources).conflicts).toEqual([])
  })

  it('keeps percentage, dice, W notation, and name-only source display intact', () => {
    const summary = aggregateEffectSummary(
      collectEquippedEffects(
        equipped(
          item('head', gearPlannerSlots.head, 'Helm', [
            { name: 'Doublestrike', modifier: '+14%', bonus: 'Enhancement' },
            { name: 'Weapon Damage', modifier: '2[W]', bonus: 'Enhancement' },
            { name: 'Damage', modifier: '4d10', bonus: 'Enhancement' },
            { name: 'Ghostly' }
          ])
        )
      )
    )

    expect(summary.find(({ name }) => name === 'Doublestrike')?.groups[0].entries[0].effect.modifier).toBe('+14%')
    expect(summary.find(({ name }) => name === 'Weapon Damage')?.groups[0].entries[0].effect.modifier).toBe('2[W]')
    expect(summary.find(({ name }) => name === 'Damage')?.groups[0].entries[0].effect.modifier).toBe('4d10')
    expect(summary.find(({ name }) => name === 'Ghostly')?.groups[0].entries[0].effect.modifier).toBeUndefined()
  })
})

describe('Gear Planner augment effect sources', () => {
  it('adds selected augment effects with item, slot, augment, and slot-index provenance', () => {
    const ruby = augment('Ruby of Strength', 'Red', [{ name: 'Strength', modifier: '+8', bonus: 'Enhancement' }])
    const head = item(
      'head',
      gearPlannerSlots.head,
      'Augment Helm',
      [{ name: 'Strength', modifier: '+10', bonus: 'Enhancement' }],
      [{ augmentType: 'Red', name: 'Ruby socket' }]
    )
    const sources = collectEquippedEffects(equipped(head), { head: { 0: ruby } })
    const augmentSource = sources.find(({ category }) => category === 'augment')

    expect(augmentSource).toMatchObject({
      id: 'head:augment:0:0',
      itemId: 'head',
      itemName: 'Augment Helm',
      slot: 'Head',
      category: 'augment',
      augmentName: 'Ruby of Strength',
      augmentSlotIndex: 0,
      augmentSlotName: 'Ruby socket'
    })
    expect(aggregateEffectSummary(sources).find(({ name }) => name === 'Strength')?.groups[0].effectiveValue).toBe(10)
    expect(resolveEffectConflicts(sources).bySourceId['head:augment:0:0']).toMatchObject({ isEffective: false })
  })

  it('lets stronger augment effects win without conflicting across bonus types', () => {
    const ruby = augment('Ruby of Strength', 'Red', [{ name: 'Strength', modifier: '+10%', bonus: 'Enhancement' }])
    const insight = augment('Insightful Ruby', 'Colorless', [{ name: 'Strength', modifier: '+5', bonus: 'Insight' }])
    const head = item(
      'head',
      gearPlannerSlots.head,
      'Augment Helm',
      [{ name: 'Strength', modifier: '+8', bonus: 'Enhancement' }],
      [{ augmentType: 'Red' }, { augmentType: 'Colorless' }]
    )
    const sources = collectEquippedEffects(equipped(head), { head: { 0: ruby, 1: insight } })
    const summary = aggregateEffectSummary(sources).find(({ name }) => name === 'Strength')

    expect(summary?.groups.find(({ bonusType }) => bonusType === 'enhancement')?.effectiveDisplay).toBe('+10%')
    expect(summary?.groups.find(({ bonusType }) => bonusType === 'insight')?.effectiveValue).toBe(5)
    expect(resolveEffectConflicts(sources).bySourceId['head:augment:0:0']).toMatchObject({ isEffective: true })
    expect(resolveEffectConflicts(sources).conflicts).toHaveLength(1)
  })

  it('keeps name-only effects valid and removes augment effects on augment or item removal', () => {
    const ruby = augment('Ruby of Ghostly', 'Red', [{ name: 'Ghostly' }])
    const head = item('head', gearPlannerSlots.head, 'Augment Helm', [], [{ augmentType: 'Red' }])
    let state = equipGearPlannerItemInSelection(createEmptyGearPlannerSelectionState(), gearPlannerSlots.head, head)
    state = setGearPlannerSlottedAugment(state, head.id, 0, ruby)

    expect(aggregateEffectSummary(collectEquippedEffects(state.equipment, state.slottedAugments))[0]).toMatchObject({
      name: 'Ghostly',
      isNumeric: false
    })
    state = setGearPlannerSlottedAugment(state, head.id, 0, null)
    expect(collectEquippedEffects(state.equipment, state.slottedAugments)).toEqual([])

    state = setGearPlannerSlottedAugment(state, head.id, 0, ruby)
    state = equipGearPlannerItemInSelection(state, gearPlannerSlots.head, null)
    expect(collectEquippedEffects(state.equipment, state.slottedAugments)).toEqual([])
  })
})

describe('Gear Planner filigree effect sources', () => {
  it('compares against the combined Prowess bonus without marking the two hosts redundant', () => {
    const effect = { name: 'Strength', modifier: 1, bonus: 'Filigree' }
    const [base] = collectEquippedEffects(equipped(item('third', gearPlannerSlots.head, 'Helm', [effect])))
    const prowess = ['weapon', 'artifact'].map((id) => ({
      ...base,
      id,
      itemId: id,
      category: 'filigree' as const,
      filigreeType: 71
    }))
    expect(resolveEffectConflicts(prowess).conflicts).toEqual([])
    expect(previewPotentialEffectConflict(effect, prowess)).toMatchObject({ currentMax: 2, isOverpowered: true })
    const resolution = resolveEffectConflicts([...prowess, base])
    expect(resolution.bySourceId[base.id].isEffective).toBe(false)
    for (const source of prowess) {
      expect(resolution.bySourceId[source.id]).toMatchObject({ isEffective: true, entries: [{ id: base.id }] })
    }
  })

  it('adds selected filigree effects with item and slot provenance and compares matching bonus types', () => {
    const host = item('host', gearPlannerSlots.mainHand, 'Sentient Dagger', [
      { name: 'Strength', modifier: 10, bonus: 'Filigree' }
    ])
    host.minimumLevel = 30
    host.source.type = 'Dagger'
    const filigree: GearPlannerFiligree = {
      id: 'filigree-strength',
      name: 'Strength Filigree',
      minimumLevel: 1,
      source: { name: 'Strength Filigree', enchantments: [{ name: 'Strength', modifier: '+12%' }, { name: 'Ghostly' }] }
    }
    let selection = equipGearPlannerItemInSelection(
      createEmptyGearPlannerSelectionState(),
      gearPlannerSlots.mainHand,
      host
    )
    selection = setGearPlannerUnlockedFiligreeSlots(selection, host.id, 1)
    selection = setGearPlannerSlottedFiligree(selection, host.id, 0, filigree)
    const sources = collectEquippedEffects(selection.equipment, selection.slottedAugments, selection.slottedFiligrees)
    const filigreeSource = sources.find(({ category }) => category === 'filigree')

    expect(filigreeSource).toMatchObject({
      id: 'host:filigree:0:0',
      category: 'filigree',
      filigreeName: 'Strength Filigree',
      filigreeSlotIndex: 0,
      itemName: 'Sentient Dagger',
      slot: 'Main Hand',
      effect: { name: 'Strength', modifier: '+12%', bonus: 'Filigree' }
    })
    expect(aggregateEffectSummary(sources).find(({ name }) => name === 'Ghostly')?.isNumeric).toBe(false)
    expect(
      resolveEffectConflicts(conflictEligibleEffectSources(sources)).bySourceId['host:filigree:0:0']
    ).toMatchObject({ isEffective: true })

    selection = setGearPlannerSlottedFiligree(selection, host.id, 0, null)
    expect(
      collectEquippedEffects(selection.equipment, selection.slottedAugments, selection.slottedFiligrees)
    ).toHaveLength(1)
    selection = setGearPlannerSlottedFiligree(selection, host.id, 0, filigree)
    selection = equipGearPlannerItemInSelection(selection, gearPlannerSlots.mainHand, null)
    expect(collectEquippedEffects(selection.equipment, selection.slottedAugments, selection.slottedFiligrees)).toEqual(
      []
    )
  })
})

describe('Gear Planner curse effect sources', () => {
  it('adds every selected curse effect with host provenance, summary normalization, and same-type conflicts', () => {
    const head = item('head', gearPlannerSlots.head, 'Cursed Helm', [
      { name: 'Strength', modifier: '+10', bonus: 'Fortune' }
    ])
    const selected = curse('Curse of Testing', [
      { name: 'Strength', modifier: '+2%', bonus: 'Fortune' },
      { name: 'Ghostly' }
    ])
    let selection = equipGearPlannerItemInSelection(createEmptyGearPlannerSelectionState(), gearPlannerSlots.head, head)
    selection = setGearPlannerSlottedCurse(selection, head.id, selected.id, [selected])
    const sources = collectEquippedEffects(
      selection.equipment,
      selection.slottedAugments,
      selection.slottedFiligrees,
      selection.slottedCurses
    )
    const curseSources = sources.filter(({ category }) => category === 'curse')

    expect(curseSources).toMatchObject([
      {
        category: 'curse',
        curseId: selected.id,
        curseName: 'Curse of Testing',
        itemId: head.id,
        itemName: 'Cursed Helm',
        slot: 'Head',
        effect: { name: 'Strength', modifier: '+2%', bonus: 'Fortune' }
      },
      { category: 'curse', effect: { name: 'Ghostly' } }
    ])
    expect(aggregateEffectSummary(sources).find(({ name }) => name === 'Strength')?.groups[0].effectiveDisplay).toBe(
      '+10'
    )
    expect(aggregateEffectSummary(sources).find(({ name }) => name === 'Ghostly')?.isNumeric).toBe(false)
    expect(resolveEffectConflicts(conflictEligibleEffectSources(sources)).bySourceId[curseSources[0].id]).toMatchObject(
      { isEffective: false }
    )

    selection = setGearPlannerSlottedCurse(selection, head.id, null, [selected])
    expect(
      collectEquippedEffects(
        selection.equipment,
        selection.slottedAugments,
        selection.slottedFiligrees,
        selection.slottedCurses
      )
    ).toHaveLength(1)
    selection = setGearPlannerSlottedCurse(selection, head.id, selected.id, [selected])
    selection = equipGearPlannerItemInSelection(selection, gearPlannerSlots.head, null)
    expect(
      collectEquippedEffects(
        selection.equipment,
        selection.slottedAugments,
        selection.slottedFiligrees,
        selection.slottedCurses
      )
    ).toEqual([])
  })

  it('compares candidates with effects that remain equipped', () => {
    const fortuneTen = item('fortune-ten', gearPlannerSlots.head, 'Fortune Ten', [
      { name: 'Strength', modifier: '+10', bonus: 'Fortune' }
    ])
    const fortuneOne = item('fortune-one', gearPlannerSlots.head, 'Fortune One', [
      { name: 'Strength', modifier: '+1', bonus: 'Fortune' }
    ])
    const lesser = { name: 'Strength', modifier: '+1', bonus: 'Fortune' }
    const greater = { name: 'Strength', modifier: '+2', bonus: 'Fortune' }

    expect(previewPotentialEffectConflict(lesser, collectEquippedEffects(equipped(fortuneTen)))).toMatchObject({
      isConflict: true,
      isOverpowered: true
    })
    expect(previewPotentialEffectConflict(greater, collectEquippedEffects(equipped(fortuneOne)))).toMatchObject({
      isConflict: true,
      isUpgrade: true
    })
  })
})

it.each([
  ['%', 9.875, '9%', 10.25, '10%', '+1%', true],
  ['%', 10.25, '10%', 9.875, '9%', '-1%', true],
  ['%', 9.25, '9%', 9.875, '9%', '—', false],
  ['[W]', 1.25, '1.25[W]', 1.5, '1.5[W]', '+0.25[W]', true]
] as const)('shows the change from %s %s to %s using displayed values', (unit, a, left, b, right, delta, changed) => {
  const before = new Map([['Bonus', { text: left, amount: a, unit }]])
  const after = new Map([['Bonus', { text: right, amount: b, unit }]])
  expect(comparisonRows(before, after)[0]).toMatchObject({ before: left, after: right, changed, delta })
})
