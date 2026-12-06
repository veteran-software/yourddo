import { candidateSetDetails } from '../gearPlanner/finding'
import {
  gearPlannerReforgingRecipesForItem,
  gearPlannerReforgingStageLabel,
  getGearPlannerEffectiveReforgingTier,
  type GearPlannerReforgingStageState
} from '../gearPlanner/reforging'
import { filigreeSetNames } from '../gearPlanner/filigrees'
import type { GearPlannerData, GearPlannerItem, GearPlannerSetBonus } from '../gearPlanner/gearPlanner.types'
import { formatGearPlannerSetEffect } from '../gearPlanner/sets'
import type { GearPlannerStandardSetDefinition } from '../gearPlanner/standardSetDefinitions'

interface SetMember {
  name: string
  level: number
  sources: Set<string>
}

interface ReferenceSet extends GearPlannerStandardSetDefinition {
  key: string
  kind: 'Gear' | 'Filigree'
  members: Map<string, SetMember>
}

const normalized = (text: string) => text.toLowerCase().trim()

type ReferenceData = Pick<GearPlannerData,
  'standardSets' | 'filigreeSetDefinitions' | 'items' | 'augments' | 'filigrees' | 'crafting' | 'reforging'>

function addMember(set: ReferenceSet | undefined, key: string, name: string, level: number, source: string) {
  if (!set) return
  const member = set.members.get(key)
  if (member) member.sources.add(source)
  else set.members.set(key, { name, level, sources: new Set([source]) })
}

type AddSet = (bonus: GearPlannerSetBonus, method: string) => void

function addHeroismSets(data: ReferenceData, item: GearPlannerItem, add: AddSet) {
  const heroism = data.crafting.heroism?.items.get(item.source.catalogId ?? 0)
  for (const recipes of heroism?.stages.values() ?? []) {
    for (const recipe of recipes) {
      for (const set of recipe.sets) add(set, 'Attuned to Heroism')
    }
  }
}

function addReforgedSets(data: ReferenceData, item: GearPlannerItem, add: AddSet) {
  for (const recipe of gearPlannerReforgingRecipesForItem(item, data.reforging)) {
    const options: GearPlannerReforgingStageState[] =
      recipe.kind === 'toggle'
        ? [{ kind: 'active' }]
        : recipe.choices.map((choice) => ({ kind: 'choice', choiceId: choice.id }))
    for (const option of options) {
      const tier = getGearPlannerEffectiveReforgingTier(item, { [recipe.stage]: option }, data.reforging)
      for (const bonus of tier?.record.source.setBonus ?? []) add(bonus, gearPlannerReforgingStageLabel[recipe.stage])
    }
  }
}

export function referenceSets(data: ReferenceData) {
  const gear = [...(data.standardSets ?? [])].map(([id, set]): ReferenceSet => ({
    ...set,
    key: 'gear:' + String(id),
    kind: 'Gear',
    members: new Map()
  }))
  const filigreeSets = data.filigreeSetDefinitions.map((set): ReferenceSet => ({
    ...set,
    key: 'filigree:' + set.name,
    kind: 'Filigree',
    members: new Map()
  }))
  const gearByName = Map.groupBy(gear, (set) => normalized(set.name))
  const gearByKey = new Map(gear.map((set) => [set.key, set]))
  const filigreeByName = new Map(filigreeSets.map((set) => [normalized(set.name), set]))

  const gearSetFor = (bonus: GearPlannerSetBonus) => {
    const exact = gearByKey.get('gear:' + String(bonus.id))
    if (exact) return exact
    const matches = gearByName.get(normalized(bonus.name))
    return matches?.length === 1 ? matches[0] : undefined
  }

  const itemNamesById = new Map<number, string>()
  function addItem(item: GearPlannerItem) {
    if (item.source.catalogId !== undefined) itemNamesById.set(item.source.catalogId, item.source.name)
    const key = JSON.stringify([item.source.catalogId, item.source.name, item.minimumLevel])
    const { baseSets, craftGroups } = candidateSetDetails(item, data)
    const direct = new Set(baseSets.map(gearSetFor))
    const add = (bonus: GearPlannerSetBonus, method?: string) => {
      const set = gearSetFor(bonus)
      if (method && direct.has(set)) return
      addMember(set, key, item.source.name, item.minimumLevel, method ? item.slot + ' · ' + method : item.slot)
    }
    for (const bonus of baseSets) add(bonus)
    for (const group of craftGroups) {
      for (const name of group.sets) add({ name }, group.label)
    }
    addHeroismSets(data, item, add)
    addReforgedSets(data, item, add)
  }
  data.items.forEach(addItem)
  for (const augment of data.augments) {
    for (const bonus of augment.setBonus ?? []) {
      addMember(
        gearSetFor(bonus),
        'augment:' + augment.name,
        augment.name,
        augment.minLevel,
        augment.augmentType + ' augment'
      )
    }
  }
  for (const filigree of data.filigrees) {
    for (const group of filigreeSetNames(filigree)) {
      addMember(filigreeByName.get(normalized(group)), filigree.id, filigree.name, filigree.minimumLevel, 'Filigree')
    }
  }
  return [...gear, ...filigreeSets]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((set) => {
      const members = [...set.members.values()].sort((a, b) => a.name.localeCompare(b.name) || a.level - b.level)
      const thresholds = [...set.thresholds]
        .sort((a, b) => a.threshold - b.threshold)
        .map((tier) => ({
          ...tier,
          requiredItem: tier.requiredItemId === undefined ? undefined : itemNamesById.get(tier.requiredItemId)
        }))
      const search = normalized(
        [
          set.name,
          ...thresholds.flatMap((tier) => tier.effects.map(formatGearPlannerSetEffect)),
          ...members.map((member) => member.name)
        ].join(' ')
      )
      return { ...set, members, thresholds, search }
    })
}
