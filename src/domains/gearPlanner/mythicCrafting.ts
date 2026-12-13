import { sourceSlotsForItem } from './sourceMapping'
import type { CraftChoice, CraftGroup } from './crafting'
import type { GearPlannerEffectSource } from './effects'
import { allGearPlannerSlots, type GearPlannerItem, type GearPlannerSlot } from './gearPlanner.types'
import type { GearPlannerSetup } from './setups'

const accessoryBoosts: Partial<Record<GearPlannerSlot, string>> = {
  Eyes: 'Goggle',
  Hands: 'Hands',
  Waist: 'Belt',
  'First Finger': 'Ring',
  'Second Finger': 'Ring',
  Trinket: 'Trinket',
  Head: 'Head',
  Neck: 'Neck',
  Cloak: 'Cloak',
  Wrists: 'Wrist',
  Feet: 'Boot'
}
const offensive = new Set(['Goggle', 'Hands', 'Belt', 'Ring', 'Trinket', 'Weapon'])
const weaponStats = ['Melee Power', 'Ranged Power', 'Spell Power: Universal']
const defenseStats = ['Physical Resistance Rating', 'Magical Resistance Rating']

export const mythicEffectNames: ReadonlyMap<number, string> = new Map([
  [0x70027e75, 'Mythic Weapon Boost +2'],
  [0x70027e7a, 'Mythic Weapon Boost +4'],
  [0x70027e79, 'Mythic Shield Boost +2'],
  [0x70027e7e, 'Mythic Shield Boost +4'],
  [0x70027e7d, 'Mythic Head Boost +1']
])

export const isMythicBoostName = (name: string) => /^Mythic\s+(?:.+\s+)?Boost\s*\+\d+$/i.test(name)
export const isMythicCraftEffect = (source: GearPlannerEffectSource) =>
  source.category === 'crafting' && source.normalizedBonusType === 'mythic'

// U82.1.0 loot assignments. Some identically named items are separate game records.
const verifiedRecords: Record<string, number[]> = {
  'Nether Orb': [1879196752],
  'Echo of The Tome of Strahd': [1879240663],
  'Arcing Sky': [1879135600, 1879166872],
  'Chill of Winter': [1879135603, 1879166873],
  'The Turmoil Within': [1879135593, 1879166874],
  'Arm of the Archons': [1879213510],
  'Epic Arm of the Archons': [1879213509],
  'Machination of Madness': [1879223807],
  'The Disciplinator': [1879135591],
  'Thrall of the Fire Temple': [1879211917],
  'Epic Thrall of the Fire Temple': [1879211916],
  'Hound of the Night': [1879242008],
  'Legendary Hound of the Night': [1879242009]
}
const verifiedNames = new Map<string | number, string>()
for (const [name, ids] of Object.entries(verifiedRecords)) {
  verifiedNames.set(name, name)
  for (const id of ids) verifiedNames.set(id, name)
}

function choices(family: string, ranks: number[], showFamily = false, idPrefix = ''): CraftChoice[] {
  return ranks.map((rank) => ({
    id: idPrefix + String(rank),
    label: '+' + String(rank) + (showFamily ? ' (' + family + ' Boost)' : ''),
    mythicName: 'Mythic ' + family + ' Boost +' + String(rank),
    effects: (offensive.has(family) ? weaponStats : defenseStats).map((name) => ({
      name,
      modifier: rank,
      bonus: 'Mythic'
    }))
  }))
}

function itemChoices({ slot, source, sourceFile }: GearPlannerItem) {
  const { type, name } = source
  const verified = verifiedNames.get(source.baseItemId ?? source.catalogId ?? name)
  if (verified === 'Machination of Madness') {
    // Earlier saves used the numeric ID for Weapon Boost on rune arms.
    return [...choices('Shield', [2, 4], true, 'shield-'), ...choices('Weapon', [2, 4], true)]
  }
  if (verified === 'The Disciplinator') return [...choices('Head', [1], true), ...choices('Shield', [4], true)]
  if (verified) return choices('Weapon', [2, 4], type !== 'Collar')
  switch (name) {
    case 'Horseshoe Crab Shield':
    case 'Mantle of the Dragonfriend':
      return choices('Weapon', [2, 4], true)
    case 'Helm of the Mroranon':
      // The original numeric selection on a helm granted resistance.
      return [...choices('Head', [1], true), ...choices('Goggle', [1, 3], true, 'goggle-')]
    case 'Epic Helm of the Red Dragon':
      return choices('Shield', [2], true)
    case 'Delicate Thimbletips':
    case 'Legendary Delicate Thimbletips':
      return choices('Goggle', [1, 3], true)
  }
  const accessory = accessoryBoosts[slot]
  if (accessory) return choices(accessory, [1, 3])
  if (type === 'Collar') return []
  if (slot === 'Armor' || slot === 'Iron Defender Armor' || slot === 'Wolf Companion Armor')
    return choices('Armor', [2, 4])
  if (slot === 'Main Hand') return choices('Weapon', [2, 4])
  if (slot !== 'Off Hand') return []
  if (type === 'Orb' || type === 'Rune Arm' || type === 'Buckler' || type?.endsWith('Shield'))
    return choices('Shield', [2, 4])
  if (sourceSlotsForItem(sourceFile, source).includes('Main Hand') || type?.startsWith('Weapon'))
    return choices('Weapon', [2, 4])
  return []
}

export function mythicCraftGroup(item: GearPlannerItem, published?: CraftGroup): CraftGroup | undefined {
  const allowed = itemChoices(item)
  const options = published
    ? published.choices.flatMap((choice) => {
        const match = allowed.find(({ id }) => id === choice.id)
        return match ? [{ ...choice, mythicName: match.mythicName }] : []
      })
    : allowed
  const roll = item.source.catalogMythicRoll
  if (roll && !options.some((choice) => choice.mythicName === roll.name))
    options.push({
      id: 'catalog-roll',
      label: roll.name.replace(/^Mythic /i, ''),
      mythicName: roll.name,
      effects: roll.effects
    })
  if (options.length) return { system: 'mythic', label: 'Mythic Boost', choices: options }
}

export function withoutMythicRolls(setup: GearPlannerSetup): GearPlannerSetup {
  let equipment = setup.equipment
  for (const slot of allGearPlannerSlots) {
    const item = equipment[slot]
    if (!item?.crafts?.some((craft) => craft.system === 'mythic')) continue
    if (equipment === setup.equipment) equipment = { ...equipment }
    equipment[slot] = { ...item, crafts: item.crafts.filter((craft) => craft.system !== 'mythic') }
  }
  return equipment === setup.equipment ? setup : { ...setup, equipment }
}
