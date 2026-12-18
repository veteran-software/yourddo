import type { EssenceCraftingData } from '../essenceCrafting/essenceCrafting.types'
import { gearPlannerAugmentIdentity } from './augments'
import {
  applyRecommendedAugments,
  collectRecommendationEffects,
  createAugmentRecommender,
  focusAbilityInputs,
  recommendationStatKey
} from './augmentRecommendations'
import { characterAllowsItem, ownerSlots, type GearOwner } from './character'
import { effectAmount, normalizeBonusType } from './effects'
import { compareFocus, focusChanges, markNativeFocus, type FocusChange } from './focusStats'
import type { GearPlannerData, GearPlannerItem, GearPlannerSlot } from './gearPlanner.types'
import { milestoneItemLevel } from './levelMilestones'
import { loadoutSnapshot } from './loadoutComparison'
import { withoutMythicRolls } from './mythicCrafting'
import { upgradeBonusBaselines, nativeUpgradeBonuses, nativeUpgradeFloor } from './nativeUpgradeBonuses'
import { equipGearPlannerItemInSelection } from './planner'
import type { GearPlannerSetup } from './setups'
import type { TroveInventory } from './trove'
import { upgradeAugmentCandidates, type UpgradeAugmentMode } from './upgradeAugments'

export interface RegearRequest {
  kind: 'Regear'
  level: number
  augmentMode: UpgradeAugmentMode
  excludeRaidGear?: boolean
  preserve?: { id: string; name: string; label: string }
}

export interface RegearResult {
  setup: GearPlannerSetup
  retained: number
  tracked: number
  changed: readonly GearPlannerSlot[]
  focus: FocusChange[]
}

// shortcut: a narrow beam can miss coordinated swaps, widen it if catalog regressions expose missed upgrades.
const beamWidth = 4
const shortlistSize = 12

function setupWithinLevel(baseline: GearPlannerSetup, slots: readonly GearPlannerSlot[], level: number) {
  let setup = { ...baseline, minimumLevel: Math.min(baseline.minimumLevel, level), maximumLevel: level }
  for (const slot of slots) {
    const item = setup.equipment[slot]
    if (!item || milestoneItemLevel(setup, item) <= level) continue
    const installed = setup.slottedAugments[item.id]
    if (installed) {
      setup = {
        ...setup,
        slottedAugments: {
          ...setup.slottedAugments,
          [item.id]: Object.fromEntries(Object.entries(installed).filter(([, augment]) => augment.minLevel <= level))
        }
      }
    }
    if (milestoneItemLevel(setup, item) > level)
      setup = { ...setup, ...equipGearPlannerItemInSelection(setup, slot, null) }
  }
  return setup
}

export function* searchRegear(
  baseline: GearPlannerSetup,
  owner: GearOwner,
  data: GearPlannerData,
  essence: EssenceCraftingData,
  request: RegearRequest,
  inventory: TroveInventory
): Generator<void, RegearResult | null> {
  const snapshot = (setup: GearPlannerSetup) =>
    loadoutSnapshot(withoutMythicRolls(setup), owner, data, essence, undefined, false)
  const before = snapshot(baseline)
  const enchantmentNames = before.enchantmentNames
  const tracked = [...before.Stats].filter(
    ([name, value]) =>
      enchantmentNames.has(name) && !value.requiresTraining && (value.amount === undefined || value.amount > 0)
  )
  const trackedByKey = new Map(tracked.map(([name, value]) => [recommendationStatKey(name), value]))
  const focuses = baseline.character.focusStats ?? []
  const focusKeys = new Set(focuses.map(recommendationStatKey))
  const focusInputs = new Set([...focusKeys, ...focusAbilityInputs(baseline.importedCharacter, focusKeys)])
  const bonusBaselines = upgradeBonusBaselines(
    before.effectSummaries,
    new Set([...focusKeys, ...tracked.map(([name]) => recommendationStatKey(name))])
  )
  const orderedGoals = [
    ...focuses,
    ...tracked.flatMap(([name]) => (focusKeys.has(recommendationStatKey(name)) ? [] : [name]))
  ]
  const augments = upgradeAugmentCandidates(data.augments, request.augmentMode, inventory).filter(
    (augment) => augment.minLevel <= request.level
  )
  const slots = ownerSlots[owner]
  const threshold = before.setProgress.flatMap((set) => set.thresholds).find((tier) => tier.id === request.preserve?.id)
  const initial = setupWithinLevel(baseline, slots, request.level)

  function scoreEnchantments(after: typeof before) {
    const enchantments = after.enchantmentNames
    let retained = 0,
      atLeast = 0,
      value = 0
    for (const [name, old] of tracked) {
      const current = after.Stats.get(name)
      if (!current || current.requiresTraining || !enchantments.has(name)) {
        value -= old.amount === undefined ? 0.5 : 1
        continue
      }
      if (old.amount === undefined) {
        retained++
        atLeast++
      } else if (current.amount !== undefined && current.amount > 0 && current.unit === old.unit) {
        retained++
        if (current.amount >= old.amount) atLeast++
        value += Math.min(1.5, current.amount / old.amount - 1)
      } else value--
    }
    const gained = [...after.Stats].filter(
      ([name, stat]) =>
        !enchantmentNames.has(name) &&
        enchantments.has(name) &&
        !stat.requiresTraining &&
        (stat.amount === undefined || stat.amount > 0)
    ).length
    // Give new effects limited weight so a long list of incidental effects cannot drown out current stats.
    return { retained, atLeast, value: value + Math.min(2, gained * 0.2) }
  }

  function score(setup: GearPlannerSetup) {
    const after = snapshot(setup)
    const enchantments = scoreEnchantments(after)
    const native = [...nativeUpgradeBonuses(after.effectSummaries, bonusBaselines)]
    const set = request.preserve
      ? after.setProgress.find((progress) => progress.thresholds.some((tier) => tier.id === request.preserve?.id))
      : undefined
    const changed = slots.filter((slot) => {
      const item = setup.equipment[slot]
      return (
        item !== baseline.equipment[slot] ||
        (item && setup.slottedAugments[item.id] !== baseline.slottedAugments[item.id])
      )
    })
    return {
      setup,
      retained: enchantments.retained,
      atLeast: enchantments.atLeast,
      value: enchantments.value + native.length * 0.75,
      changed,
      setCount: Math.min(threshold?.threshold ?? 0, set?.count ?? 0),
      preservesSet: !request.preserve || after.Sets.has(request.preserve.id),
      focus: markNativeFocus(focusChanges(focuses, before.Stats, after.Stats), native)
    }
  }
  type Score = ReturnType<typeof score>
  function compare(a: Score, b: Score) {
    return (
      Number(b.preservesSet) - Number(a.preservesSet) ||
      b.setCount - a.setCount ||
      compareFocus(a.focus, b.focus) ||
      b.value - a.value ||
      b.retained - a.retained ||
      b.atLeast - a.atLeast ||
      a.changed.length - b.changed.length
    )
  }

  function shortlist(slot: GearPlannerSlot) {
    const items = data.itemsBySlot[slot]
      .flatMap((item) => {
        if (
          item.id === initial.equipment[slot]?.id ||
          (request.excludeRaidGear && item.source.isRaidItem === true) ||
          Math.max(item.minimumLevel, item.absoluteMinimumLevel ?? 0) > request.level ||
          !characterAllowsItem(baseline.character, item)
        )
          return []
        const relevant = new Map<string, number>()
        let nativeUpgrades = 0
        for (const effect of item.source.enchantments ?? []) {
          if (effect.displayOnly) continue
          const key = recommendationStatKey(effect.name)
          const old = trackedByKey.get(key)
          const value = effect.modifier === undefined ? 1 : Math.max(0, effectAmount(effect))
          const floor = nativeUpgradeFloor(bonusBaselines.get(key), normalizeBonusType(effect.bonus))
          nativeUpgrades += Number(value > (floor ?? Infinity))
          if (old || focusInputs.has(key)) relevant.set(key, Math.max(relevant.get(key) ?? 0, value))
        }
        return [
          {
            item,
            relevant,
            nativeUpgrades,
            preserves: Boolean(
              request.preserve && item.source.setBonus?.some(({ name }) => name === request.preserve?.name)
            ),
            merit: [...relevant].reduce(
              (sum, [key, value]) =>
                sum +
                (value > 0
                  ? 2 + Math.min(2, value / (trackedByKey.get(key)?.amount ?? 1)) + Number(focusInputs.has(key))
                  : 0),
              0
            ),
            socketCount: item.source.augments?.length ?? 0
          }
        ]
      })
      .sort(
        (a, b) =>
          b.merit - a.merit ||
          (b.item.source.enchantments?.length ?? 0) - (a.item.source.enchantments?.length ?? 0) ||
          b.item.minimumLevel - a.item.minimumLevel
      )
    const choices = new Set(items.slice(0, shortlistSize).map(({ item }) => item))
    const distinct = new Set([
      ...focusInputs,
      ...(baseline.equipment[slot]?.source.enchantments ?? []).map((effect) => recommendationStatKey(effect.name))
    ])
    for (const key of [...distinct].slice(0, shortlistSize)) {
      const strongest = items.reduce<(typeof items)[number] | undefined>(
        (best, candidate) => ((candidate.relevant.get(key) ?? 0) > (best?.relevant.get(key) ?? 0) ? candidate : best),
        undefined
      )
      if (strongest) choices.add(strongest.item)
    }
    for (const { item } of items.filter(({ preserves }) => preserves).slice(0, beamWidth)) choices.add(item)
    const native = items.filter(({ nativeUpgrades }) => nativeUpgrades > 0)
    native.sort((a, b) => b.nativeUpgrades - a.nativeUpgrades)
    for (const { item } of native.slice(0, beamWidth)) choices.add(item)
    const targetTier = Math.max(request.level - 4, (baseline.equipment[slot]?.minimumLevel ?? 0) + 1)
    for (const { item } of items.filter((candidate) => candidate.item.minimumLevel >= targetTier).slice(0, beamWidth))
      choices.add(item)
    if (augments.length)
      for (const { item } of items.filter(({ socketCount }) => socketCount > 0).slice(0, beamWidth)) choices.add(item)
    return [...choices]
  }

  function signature(setup: GearPlannerSetup) {
    return JSON.stringify(
      slots.map((slot) => {
        const item = setup.equipment[slot]
        return (
          item && [
            item.id,
            Object.entries(setup.slottedAugments[item.id] ?? {}).map(([index, augment]) => [
              index,
              gearPlannerAugmentIdentity(augment)
            ])
          ]
        )
      })
    )
  }

  function keepBest(next: Map<string, Score>, result: Score) {
    const key = signature(result.setup)
    const prior = next.get(key)
    if (!prior || compare(result, prior) < 0) next.set(key, result)
  }

  function* scoreSlot(entry: Score, slot: GearPlannerSlot, items: readonly GearPlannerItem[]) {
    const open: { item: GearPlannerItem; result: Score }[] = []
    const incumbent = entry.setup.equipment[slot]
    if (incumbent) open.push({ item: incumbent, result: entry })
    for (const item of items) {
      const selection = equipGearPlannerItemInSelection(entry.setup, slot, item)
      if (selection === entry.setup) continue
      const result = score({ ...entry.setup, ...selection })
      if (item.source.augments?.length) open.push({ item, result })
      yield result
    }
    if (!augments.length || !open.length) return
    const projection = withoutMythicRolls(entry.setup)
    const recommend = createAugmentRecommender(
      projection,
      data,
      augments,
      orderedGoals,
      collectRecommendationEffects(projection, essence, data.reforging)
    )
    open.sort((a, b) => compare(a.result, b.result))
    for (const { item, result } of open.slice(0, beamWidth)) {
      const upgraded = applyRecommendedAugments(result.setup, item, data.reforging, recommend(item))
      yield upgraded === result.setup ? undefined : score(upgraded)
    }
  }

  // Evaluate the main hand first so the off-hand search sees the resulting weapon compatibility.
  const order = [...slots].sort((a, b) => Number(b === 'Main Hand') - Number(a === 'Main Hand'))
  const start = score(initial)
  let beam = [start]
  for (const slot of order) {
    const items = shortlist(slot)
    yield
    const next = new Map<string, Score>()
    for (const entry of beam) {
      keepBest(next, entry)
      for (const result of scoreSlot(entry, slot, items)) {
        if (result) keepBest(next, result)
        yield
      }
    }
    beam = [...next.values()].sort(compare).slice(0, beamWidth)
  }
  const best = [...beam, start].filter(({ preservesSet }) => preservesSet).sort(compare)[0]
  return best
    ? { setup: best.setup, retained: best.retained, changed: best.changed, focus: best.focus, tracked: tracked.length }
    : null
}
