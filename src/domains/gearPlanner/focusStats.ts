import { displayedGain, formatAmount } from './effectAmounts'
import {
  focusAbilityInputs,
  itemRecommendationSources,
  type AugmentRecommendationSetup,
  type AugmentSelection,
  type RecommendedAugment,
  recommendationStatKey,
  recommendationStats
} from './augmentRecommendations'
import { skillObjective } from './statObjectives'
import { conflictsWithExclusiveItem, hasOtherGearPlannerMinorArtifact, equipGearPlannerItem, type GearPlannerCandidate, type GearPlannerEquipment } from './planner'
import { combinedLoadoutEffects } from './importedCharacter'
import { slotOwner } from './character'
import type { GearPlannerEffectSource } from './effects'
import type { GearPlannerItem } from './gearPlanner.types'
import type { loadoutSnapshot } from './loadoutComparison'

type Stats = ReturnType<typeof loadoutSnapshot>['Stats']
export interface FocusChange {
  name: string
  delta: number
  unit: string
}

function lookup(stats: Stats, name: string) {
  const exact = stats.get(name)
  if (exact) return exact
  const lower = skillObjective(name).toLowerCase()
  for (const [label, entry] of stats) if (skillObjective(label).toLowerCase() === lower) return entry
}

export function focusChanges(names: readonly string[], before: Stats, after: Stats): FocusChange[] {
  return names.map((name) => {
    const from = lookup(before, name)
    const to = lookup(after, name)
    const comparable =
      (!from || from.amount !== undefined) &&
      (!to || to.amount !== undefined) &&
      (!from || !to || from.unit === to.unit)
    return {
      name,
      delta: comparable ? displayedGain(from, to) : 0,
      unit: to?.unit ?? from?.unit ?? ''
    }
  })
}

export function compareFocus(a: FocusChange[], b: FocusChange[]) {
  for (let i = 0; i < a.length; i++) {
    const direction = Math.sign(b[i].delta) - Math.sign(a[i].delta)
    if (direction) return direction
    if (a[i].unit !== b[i].unit) continue
    const difference = b[i].delta - a[i].delta
    if (difference) return difference
  }
  return 0
}

export function focusSummary(changes: FocusChange[]) {
  return changes
    .filter((entry) => entry.delta)
    .map(({ name, delta, unit }) => name + ' ' + formatAmount(delta, unit, true))
    .join(' · ')
}

const emptyRecommendations: readonly AugmentSelection[] = []

export function eligibleFocusCandidates(candidates: readonly GearPlannerCandidate[], equipment: GearPlannerEquipment) {
  return candidates.filter(({ item }) =>
    !conflictsWithExclusiveItem(equipment, item) && !hasOtherGearPlannerMinorArtifact(equipment, item.slot, item))
}

export function createBrowserFocusRanker(
  names: readonly string[],
  recommend: (item: GearPlannerItem) => readonly RecommendedAugment[],
  setup: AugmentRecommendationSetup,
  effects: readonly GearPlannerEffectSource[]
) {
  const priorities = names.map((name, index) => ({
    name,
    position: index + 1,
    key: recommendationStatKey(name)
  }))
  const keys = new Set(priorities.map(({ key }) => key))
  const character = setup.importedCharacter
  const project = focusAbilityInputs(character, keys).size > 0 ||
    character?.untrainedSkills?.some(name => keys.has(recommendationStatKey(name)))
  const baselines = new Map<GearPlannerItem['slot'], ReturnType<typeof recommendationStats>>()
  function retained(equipment: GearPlannerEquipment) {
    const ids = new Set(
      Object.values(equipment).flatMap((item) => (item && slotOwner(item.slot) === 'Character' ? [item.id] : []))
    )
    return effects.filter((source) => source.itemId && ids.has(source.itemId))
  }
  function projectedStats(item: GearPlannerItem, recommended: readonly RecommendedAugment[]) {
    const slot = item.slot
    let before = baselines.get(slot)
    if (!before) {
      const empty = equipGearPlannerItem(setup.equipment, slot, null)
      before = recommendationStats(combinedLoadoutEffects(retained(empty), character, empty, 'Character'))
      baselines.set(slot, before)
    }
    const equipped = equipGearPlannerItem(setup.equipment, slot, item)
    if (equipped[slot]?.id !== item.id) return recommendationStats([])
    const sources = retained(equipped)
    for (const source of itemRecommendationSources(item, undefined, recommended)) {
      if (setup.equipment[slot]?.id === item.id && source.category === 'equipped-item') continue
      sources.push({ ...source, itemId: item.id, slot })
    }
    const after = recommendationStats(combinedLoadoutEffects(sources, character, equipped, 'Character'))
    for (const key of keys) {
      const next = after.get(key)
      const prior = before.get(key)
      const value = next ?? prior
      if (value?.amount === undefined) continue
      const amount = displayedGain(prior, next)
      after.set(key, { ...value, amount, text: formatAmount(amount, value.unit, true) })
    }
    return after
  }
  function score(item: GearPlannerItem) {
    const recommended = recommend(item)
    const stats =
      project && slotOwner(item.slot) === 'Character'
        ? projectedStats(item, recommended)
        : recommendationStats(itemRecommendationSources(item, keys, recommended))
    const augments: readonly AugmentSelection[] = recommended
    const matches = priorities.flatMap(({ name, position, key }) => {
      const value = stats.get(key)
      return value?.amount !== undefined && value.amount > 0 ? [{ name, position, ...value }] : []
    })
    return { matches, augments, amounts: priorities.map(({ key }) => Math.max(stats.get(key)?.amount ?? 0, 0)) }
  }
  const scores = new WeakMap<GearPlannerItem, ReturnType<typeof score>>()
  function rank(candidates: readonly GearPlannerCandidate[], focusFirst: boolean) {
    if (!focusFirst || !keys.size)
      return candidates.map((candidate) => ({ candidate, matches: [], augments: emptyRecommendations }))

    return candidates
      .map((candidate) => {
        let result = scores.get(candidate.item)
        if (!result) {
          result = score(candidate.item)
          scores.set(candidate.item, result)
        }
        return { candidate, ...result }
      })
      .sort((a, b) => {
        for (const [index, amount] of a.amounts.entries()) {
          const difference = b.amounts[index] - amount
          if (difference) return difference
        }
        return 0
      })
  }
  return { rank, score, scores }
}

export type BrowserFocusScore = ReturnType<ReturnType<typeof createBrowserFocusRanker>['score']>
