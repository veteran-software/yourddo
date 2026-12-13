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
import { ownerSlots, slotOwner, type GearOwner } from './character'
import { aggregateEffectSummary, type GearPlannerEffectSource } from './effects'
import type { GearPlannerItem } from './gearPlanner.types'
import type { loadoutSnapshot } from './loadoutComparison'
import { upgradeBonusBaselines, nativeUpgradeBonuses, nativeUpgradeFloor } from './nativeUpgradeBonuses'

type Stats = ReturnType<typeof loadoutSnapshot>['Stats']
export interface FocusChange {
  name: string
  delta: number
  unit: string
  nativeUpgrade?: boolean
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
    const native = Number(Boolean(b[i].nativeUpgrade)) - Number(Boolean(a[i].nativeUpgrade))
    if (native) return native
    const difference = b[i].delta - a[i].delta
    if (difference) return difference
  }
  return 0
}

export function markNativeFocus(changes: FocusChange[], upgrades: readonly { name: string }[]) {
  if (!upgrades.length) return changes
  const names = new Set(upgrades.map(({ name }) => name))
  return changes.map((change) =>
    change.delta > 0 && names.has(recommendationStatKey(change.name))
      ? { ...change, nativeUpgrade: true }
      : change
  )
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
  const canonicalSummary = (sources: readonly GearPlannerEffectSource[]) => aggregateEffectSummary(
    sources.map((source) => ({ ...source, normalizedName: recommendationStatKey(source.effect.name) }))
  )
  const effectsByOwner = Map.groupBy(effects, ({ slot }) => slotOwner(slot ?? ''))
  const bonusBaselinesByOwner = new Map(
    (Object.keys(ownerSlots) as GearOwner[]).map((owner) => [
      owner, upgradeBonusBaselines(canonicalSummary(effectsByOwner.get(owner) ?? []), keys)
    ])
  )

  function retained(equipment: GearPlannerEquipment, owner: GearOwner) {
    const ids = new Set(
      Object.values(equipment).flatMap((item) => (item && slotOwner(item.slot) === owner ? [item.id] : []))
    )
    return effects.filter((source) => source.itemId && ids.has(source.itemId))
  }
  function projectedSources(item: GearPlannerItem, additions: readonly GearPlannerEffectSource[], owner: GearOwner) {
    const equipped = equipGearPlannerItem(setup.equipment, item.slot, item)
    if (equipped[item.slot]?.id !== item.id) return undefined
    const sources = retained(equipped, owner)
    for (const source of additions) {
      if (setup.equipment[item.slot]?.id === item.id && source.category === 'equipped-item') continue
      sources.push({ ...source, itemId: item.id, slot: item.slot })
    }
    return combinedLoadoutEffects(sources, character, equipped, owner)
  }
  function projectedStats(slot: GearPlannerItem['slot'], sources: readonly GearPlannerEffectSource[] | undefined) {
    if (!sources) return recommendationStats([])
    let before = baselines.get(slot)
    if (!before) {
      const empty = equipGearPlannerItem(setup.equipment, slot, null)
      before = recommendationStats(combinedLoadoutEffects(retained(empty, 'Character'), character, empty, 'Character'))
      baselines.set(slot, before)
    }
    const after = recommendationStats(sources)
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
    const owner = slotOwner(item.slot)
    const projectFocus = project && owner === 'Character'
    const bonusBaselines = bonusBaselinesByOwner.get(owner)
    const additions = itemRecommendationSources(item, projectFocus ? undefined : keys, recommended)
    const hasNativeCandidate = bonusBaselines?.size && additions.some((source) =>
      source.category === 'equipped-item' &&
      source.comparisonValue > (nativeUpgradeFloor(bonusBaselines.get(source.normalizedName), source.normalizedBonusType) ?? Infinity)
    )
    const projected = projectFocus || hasNativeCandidate ? projectedSources(item, additions, owner) : undefined
    const stats = projectFocus ? projectedStats(item.slot, projected) : recommendationStats(additions)
    const native = hasNativeCandidate && projected
      ? new Set(Array.from(nativeUpgradeBonuses(canonicalSummary(projected), bonusBaselines), ({ name }) => name))
      : undefined
    const augments: readonly AugmentSelection[] = recommended
    const matches = priorities.flatMap(({ name, position, key }) => {
      const value = stats.get(key)
      return value?.amount !== undefined && value.amount > 0 ? [{ name, position, ...value }] : []
    })
    return {
      matches, augments,
      amounts: priorities.map(({ key }) => Math.max(stats.get(key)?.amount ?? 0, 0)),
      native: priorities.map(({ key }) => Boolean(native?.has(key)))
    }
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
          const native = Number(b.native[index]) - Number(a.native[index])
          if (native) return native
          const difference = b.amounts[index] - amount
          if (difference) return difference
        }
        return 0
      })
  }
  return { rank, score, scores }
}

export type BrowserFocusScore = ReturnType<ReturnType<typeof createBrowserFocusRanker>['score']>
