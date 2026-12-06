import type { GearPlannerSourceItem } from '../gearPlanner/gearPlanner.types'

const monkWeapons = new Set(['Handwraps', 'Kama', 'Quarterstaff', 'Shuriken', 'Unarmed'])
const training = new Map<number, string[]>([
  [1879110234, ['Short Bow', 'Long Bow']], // Zen Archery
  [1879088344, ['Long Sword']], // Whirling Steel Strike
  [1879155040, ['Short Sword']], // Basic Ninja Training
  [1879242375, ['Dagger', 'Kukri']], // Deadly Blades
  [1879268352, ['Long Sword']], // Lotus Blades
  [1879268350, ['Long Bow', 'Short Bow']], // Grants Zen Archery
  [1879268390, ['Sickle']],
  [1879295534, ['Light Pick', 'Heavy Pick']], // Tranquility in Strife choices
  [1879295506, ['Light Hammer', 'Warhammer']],
  [1879295574, ['Hand Axe', 'Battle Axe', 'Sickle']]
])

// One With The Blade applies only to melee weapons in the purchased Kensei Focus.
const focusWeapons = new Map<number, string[]>([
  [1879177078, ['Dagger', 'Kukri', 'Rapier', 'Short Sword']],
  [1879177079, ['Falchion', 'Great Sword', 'Long Sword', 'Scimitar']],
  [1879177080, ['Club', 'Dagger', 'Scimitar', 'Sickle']],
  [1879177081, ['Battle Axe', 'Great Axe', 'Hand Axe']],
  [1879177084, ['Light Pick', 'Heavy Pick', 'Light Hammer', 'Warhammer', 'Maul']],
  [1879177085, ['Club', 'Light Mace', 'Heavy Mace', 'Great Club', 'Morningstar']]
])

export function trainedCenteringWeapons(has: (id: number) => boolean, dwarf: boolean) {
  const types = new Set<string>()
  function addTrained(groups: ReadonlyMap<number, string[]>) {
    for (const [id, weapons] of groups) {
      if (!has(id)) continue
      for (const type of weapons) types.add(type)
    }
  }
  addTrained(training)
  if (has(1879177591)) {
    addTrained(focusWeapons)
    if (has(1879177081) && (dwarf || has(1879177089))) types.add('Dwarven War Axe')
    if (has(1879177079) && has(1879177089)) {
      types.add('Bastard Sword')
      types.add('Khopesh')
    }
  }
  return [...types]
}

export function weaponAllowsCentering(item?: Pick<GearPlannerSourceItem, 'type' | 'enchantments'>, trained?: readonly string[]) {
  return !item || monkWeapons.has(item.type ?? '') || !!trained?.includes(item.type ?? '') ||
    !!item.enchantments?.some(e => e.name.toLowerCase() === 'ki weapon')
}
