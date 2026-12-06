import { collectEquippedEffects } from './effects'
import { createAugmentRecommender } from './augmentRecommendations'
import { createBrowserFocusRanker, eligibleFocusCandidates } from './focusStats'
import { createGearPlannerSetup } from './setups'
import { emptyGearPlannerReforgingData } from './reforging'
import { describe, expect, it } from 'vitest'
import {
  collectSelectedAugmentSetMemberships,
  gearPlannerAugmentIdentity,
  getCompatibleGearPlannerAugments,
  isCompatibleGearPlannerAugment
} from './augments.ts'
import {
  type GearPlannerAugment,
  type GearPlannerAugmentSlot,
  type GearPlannerItem,
  gearPlannerSlots
} from './gearPlanner.types.ts'
import { createEmptyGearPlannerEquipment, prepareGearPlannerCandidates } from './planner.ts'

const recommendationData = { reforging: emptyGearPlannerReforgingData, filigreeSetDefinitionByName: new Map() }

const slot = (augmentType: string): GearPlannerAugmentSlot => ({ augmentType })

const augment = (name: string, augmentType: string): GearPlannerAugment => ({
  name,
  augmentType,
  minLevel: 1,
  effectsAdded: [],
  source: { name, augmentType, minLevel: 1, effectsAdded: [] }
})

describe('Gear Planner augment compatibility', () => {
  it.each([
    ['Red Slot', ['Red', 'Colorless'], ['Blue']],
    ['Blue', ['Blue', 'Colorless'], ['Red']],
    ['Yellow Slot', ['Yellow', 'Colorless'], ['Blue']],
    ['Purple', ['Purple', 'Red', 'Blue', 'Colorless'], ['Yellow']],
    ['Orange Slot', ['Orange', 'Red', 'Yellow', 'Colorless'], ['Blue']],
    ['Green', ['Green', 'Blue', 'Yellow', 'Colorless'], ['Red']]
  ])('applies legacy compatibility for %s', (augmentSlot, accepted, rejected) => {
    for (const type of accepted)
      expect(isCompatibleGearPlannerAugment(slot(augmentSlot), augment(type, type))).toBe(true)
    for (const type of rejected)
      expect(isCompatibleGearPlannerAugment(slot(augmentSlot), augment(type, type))).toBe(false)
  })

  it('uses normalized exact matches for special and unknown slots', () => {
    expect(isCompatibleGearPlannerAugment(slot('Sun Slot'), augment('Sun Augment', 'Sun'))).toBe(true)
    expect(isCompatibleGearPlannerAugment(slot('Sun Slot'), augment('Moon Augment', 'Moon'))).toBe(false)
    expect(
      isCompatibleGearPlannerAugment(
        slot('Lamordia: Dolorous Slot (Armor)'),
        augment('Dolorous Invigorator', 'Lamordia: Dolorous (Armor)')
      )
    ).toBe(true)
    expect(
      isCompatibleGearPlannerAugment(
        slot('Lamordia: Dolorous Slot (Armor)'),
        augment('Dolorous Acid', 'Lamordia: Dolorous (Weapon)')
      )
    ).toBe(false)

    const special = slot('Isle of Dread: Claw Slot (Weapon)')
    expect(isCompatibleGearPlannerAugment(special, augment('Brightclaw', 'Isle of Dread: Claw (Weapon)'))).toBe(true)
    expect(isCompatibleGearPlannerAugment(special, augment('Wrong claw', 'Isle of Dread: Claw (Accessory)'))).toBe(
      false
    )

    const unknown = slot('Mystery Slot')
    expect(isCompatibleGearPlannerAugment(unknown, augment('Mystery', 'Mystery'))).toBe(true)
    expect(isCompatibleGearPlannerAugment(unknown, augment('Colorless', 'Colorless'))).toBe(false)
  })

  it('keeps blank production augment types valid but unavailable to normal slots', () => {
    const greenSteel = augment('Green Steel Augment (Equipment, Tier 1, air dominion ethereal)', '')
    const red = augment('Ruby', 'Red')

    expect(isCompatibleGearPlannerAugment(slot('Red'), greenSteel)).toBe(false)
    expect(getCompatibleGearPlannerAugments(slot('Red Slot'), [greenSteel, red])).toEqual([red])
  })

  it('uses source-backed stable identities for same-name source records', () => {
    const first = augment('Green Steel Augment', '')
    const second = { ...first, source: { ...first.source, foundIn: ['different recipe'] } }

    expect(gearPlannerAugmentIdentity(first)).not.toBe(gearPlannerAugmentIdentity(second))
  })
})

describe('selected augment metadata', () => {
  it('preserves selected augment set memberships for later set counting', () => {
    const selected = {
      ...augment('Set Augment: Arcane Barrier', 'Colorless'),
      setBonus: [{ name: 'Arcane Barrier' }]
    }
    const item: GearPlannerItem = {
      id: 'head',
      slot: gearPlannerSlots.head,
      sourceFile: 'test.json',
      minimumLevel: 30,
      source: { name: 'Set Helm', augments: [slot('Colorless')] }
    }
    const equipment = { ...createEmptyGearPlannerEquipment(), Head: item }

    expect(collectSelectedAugmentSetMemberships(equipment, { head: { 0: selected } })).toMatchObject([
      { item, slotIndex: 0, augment: selected, setBonus: { name: 'Arcane Barrier' } }
    ])
  })
})

it('ranks legal augments by the actual derived HP gain and respects stacking and ability breakpoints', () => {
  const setup = createGearPlannerSetup('hero', 'Fighter')
  const snapshot = {
    name: 'Fighter',
    classes: 'Fighter 8',
    level: 8,
    skipped: 0,
    modifiers: [{ stat: 'Constitution', value: 9, source: 'Starting score' }],
    abilityModifiers: [{ stat: 'Maximum Hit Points', ability: 'Constitution' as const, times: 8 }]
  }
  setup.importedCharacter = snapshot
  const item: GearPlannerItem = {
    id: 'helm',
    slot: 'Head',
    sourceFile: '',
    minimumLevel: 8,
    source: { name: 'Helm', augments: [slot('Blue'), slot('Blue')] }
  }
  const con = {
    ...augment('Diamond', 'Colorless'),
    effectsAdded: [{ name: 'Constitution', modifier: 1, bonus: 'Enhancement' }]
  }
  const hp = { ...augment('Vitality', 'Blue'), effectsAdded: [{ name: 'Maximum Hit Points', modifier: 5 }] }
  const names = ['Maximum Hit Points']
  const recommend = createAugmentRecommender(setup, recommendationData, [hp, con], names, [])
  expect(recommend(item).map((row) => row.augment)).toEqual([con, hp])
  expect(createBrowserFocusRanker(names, recommend, setup, []).score(item).amounts).toEqual([13])
  const plain = { ...item, source: { name: 'Amulet of the Brute', enchantments: con.effectsAdded } }
  expect(createBrowserFocusRanker(names, recommend, setup, []).score(plain).amounts).toEqual([8])
  const socketed = { ...item, source: { ...item.source, enchantments: con.effectsAdded } }
  const combined = createBrowserFocusRanker(names, recommend, setup, []).score(socketed)
  expect(combined.amounts).toEqual([13])
  expect(combined.augments.map((row) => row.augment)).toEqual([hp])
  snapshot.modifiers[0].value = 10
  expect(recommend(item).map((row) => row.augment)).toEqual([hp])
  expect(createBrowserFocusRanker(names, recommend, setup, []).score(plain).matches).toEqual([])
  setup.importedCharacter = undefined
  expect(createAugmentRecommender(setup, recommendationData, [con], names, [])(item)).toEqual([])
})

it('only ranks equippable focus candidates while allowing replacements in the occupied slot', () => {
  const helm: GearPlannerItem = { id: 'helm', slot: 'Head', minimumLevel: 1, sourceFile: '', source: { name: 'Crown', artifactType: 'Minor Artifact' } }
  const ring: GearPlannerItem = { ...helm, id: 'ring', slot: 'First Finger', source: { name: 'Ring', exclusive: true, catalogId: 42 } }
  const other: GearPlannerItem = { ...ring, id: 'second', slot: 'Second Finger' }
  const artifact: GearPlannerItem = { ...helm, id: 'neck', slot: 'Neck' }
  const candidates = prepareGearPlannerCandidates([helm, ring, other, artifact])
  const equipment = { ...createEmptyGearPlannerEquipment(), Head: helm, 'First Finger': ring }
  expect(eligibleFocusCandidates(candidates, equipment).map(c => c.item)).toEqual(candidates.filter(c => c.item === helm || c.item === ring).map(c => c.item))
  expect(eligibleFocusCandidates(candidates, createEmptyGearPlannerEquipment())).toEqual(candidates)
})

it('keeps gear and socket bonuses to untrained skills out of character focus gains', () => {
  const setup = createGearPlannerSetup('caster', 'Warlock')
  setup.importedCharacter = { name: 'Warlock', classes: 'Warlock 1', level: 1, skipped: 0, modifiers: [], abilityModifiers: [], untrainedSkills: ['Skill: Perform'] }
  const effect = { name: 'Skill: Perform', modifier: 3 }
  const gem = { ...augment('Perform', 'Blue'), effectsAdded: [effect] }
  const item: GearPlannerItem = { id: 'hat', slot: 'Head', sourceFile: '', minimumLevel: 1, source: { name: 'Hat', augments: [slot('Blue')], enchantments: [effect] } }
  const names = ['Skill: Perform']
  const recommend = createAugmentRecommender(setup, recommendationData, [gem], names, [])
  expect(recommend(item)).toEqual([])
  expect(createBrowserFocusRanker(names, recommend, setup, []).score(item).matches).toEqual([])
})

it.each(['Artifact', 'Enhancement'])('suggests only net %s gains across occupied and open sockets', (bonus) => {
  const setup = createGearPlannerSetup('hero', 'Fighter')
  const helm: GearPlannerItem = {
    id: 'helm', slot: 'Head', minimumLevel: 10, sourceFile: '',
    source: { name: 'Socket helm', augments: [slot('Blue'), slot('Blue'), slot('Blue')] }
  }
  const gem = (name: string, modifier: number, type = bonus) => ({
    ...augment(name, 'Blue'), effectsAdded: [{ name: 'Strength', modifier, bonus: type }]
  })
  const worn = gem('Slotted', 5)
  const stronger = gem('Stronger', 7)
  const insight = gem('Insightful', 1, 'Insight')
  setup.equipment.Head = helm
  setup.slottedAugments = { helm: { 0: worn } }
  const suggest = (options: GearPlannerAugment[]) => createAugmentRecommender(
    setup, recommendationData, options, ['Strength'], collectEquippedEffects(setup.equipment, setup.slottedAugments)
  )(helm)
  expect(suggest([worn, gem('Equal', 5), gem('Weaker', 3)])).toEqual([])
  expect(suggest([worn, insight, stronger])).toMatchObject([
    { index: 1, augment: stronger, focusGain: '+2 Strength' },
    { index: 2, augment: insight, focusGain: '+1 Strength' }
  ])
  setup.slottedAugments = { helm: { 0: worn, 1: stronger, 2: insight } }
  expect(suggest([gem('Bigger', 10)])).toEqual([])
})

it('uses post-swap set tiers and imported typed bonuses when recommending augments', () => {
  const setup = createGearPlannerSetup('hero', 'Fighter')
  const effect = { name: 'Strength', bonus: 'Artifact', modifier: 5 }
  const standardSets = new Map([['Sentinel', { name: 'Sentinel', thresholds: [{ threshold: 2, effects: [effect] }] }]])
  const helm: GearPlannerItem = {
    id: 'helm', slot: 'Head', minimumLevel: 10, sourceFile: '',
    source: { name: 'Set helm', setBonus: [{ name: 'Sentinel' }], augments: [slot('Blue')] }
  }
  setup.equipment.Feet = { ...helm, id: 'boots', slot: 'Feet' }
  setup.equipment.Head = helm
  const gem = { ...augment('Ruby', 'Colorless'), effectsAdded: [effect] }
  const recommend = () => createAugmentRecommender(setup, { ...recommendationData, standardSets }, [gem], ['Strength'], [])
  const plain = { ...helm, id: 'plain', source: { ...helm.source, setBonus: [] } }
  expect(recommend()(helm)).toEqual([])
  expect(recommend()(plain)).toMatchObject([{ augment: gem, focusGain: '+5 Strength' }])
  setup.importedCharacter = { name: 'Hero', classes: 'Fighter 1', level: 1, skipped: 0, abilityModifiers: [],
    modifiers: [{ stat: 'Strength', source: 'Trained bonus', value: 5, bonus: 'Artifact' }] }
  expect(recommend()(plain)).toEqual([])
})

it('checks already slotted attack-form bonuses against the weapon being considered', () => {
  const setup = createGearPlannerSetup('hero', 'Fighter')
  const helm: GearPlannerItem = {
    id: 'helm', slot: 'Head', minimumLevel: 10, sourceFile: '', source: { name: 'Helm', augments: [slot('Blue')] }
  }
  setup.equipment.Head = helm
  const effect = { name: 'Accuracy', modifier: 5, bonus: 'Enhancement' }
  setup.slottedAugments = { helm: { 0: { ...augment('Ranged accuracy', 'Blue'), effectsAdded: [{ ...effect, attackForms: ['ranged'] }] } } }
  const gem = { ...augment('Accuracy', 'Blue'), effectsAdded: [effect] }
  const suggest = createAugmentRecommender(setup, recommendationData, [gem], ['Accuracy'],
    collectEquippedEffects(setup.equipment, setup.slottedAugments))
  const weapon: GearPlannerItem = { ...helm, id: 'weapon', slot: 'Main Hand', source: { ...helm.source, type: 'Long Bow' } }
  expect(suggest(weapon)).toEqual([])
  expect(suggest({ ...weapon, source: { ...weapon.source, type: 'Dagger' } })).toMatchObject([{ augment: gem }])
})
