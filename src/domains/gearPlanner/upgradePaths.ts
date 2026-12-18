import { displayedGain, formatAmount } from './effectAmounts'
import { compareFocus, focusChanges, markNativeFocus, type FocusChange } from './focusStats'
import {
  applyRecommendedAugments,
  collectRecommendationEffects,
  createAugmentRecommender,
  recommendationStatKey,
  type RecommendedAugment
} from './augmentRecommendations'
import type { EssenceCraftingData } from '../essenceCrafting/essenceCrafting.types'
import { characterAllowsItem, ownerSlots, type GearOwner } from './character'
import { isCompatibleGearPlannerAugment } from './augments'
import { bonusLabel } from './statObjectives'
import { farmingList } from './farming'
import {
  gearPlannerPetSlots,
  gearPlannerSlots,
  type GearPlannerData,
  type GearPlannerSlot,
  type GearPlannerItem
} from './gearPlanner.types'
import { loadoutSnapshot, comparisonRows } from './loadoutComparison'
import { withoutMythicRolls } from './mythicCrafting'
import { upgradeBonusBaselines, nativeUpgradeBonuses } from './nativeUpgradeBonuses'
import { equipGearPlannerItemInSelection, setGearPlannerSlottedAugment } from './planner'
import { getEffectiveGearPlannerAugmentSlots } from './reforging'
import type { GearPlannerSetup } from './setups'
import type { TroveInventory } from './trove'
import { upgradeAugmentCandidates, type UpgradeAugmentMode } from './upgradeAugments'

export interface PathRequest {
  tierLabels?: Record<string, string>
  kind: 'Stat' | 'Set tier' | 'Set bonuses' | 'Focus stats'
  objective: string
  bonusType?: string
  locked: string[]
  protectedTiers: string[]
  character: string
  excludeRaidGear?: boolean
  augmentMode?: UpgradeAugmentMode
}

export interface UpgradePath {
  name: string
  slot: GearPlannerSlot
  change: string
  setup: GearPlannerSetup
  gain: number
  nativeUpgrades: number
  changesItemType: boolean
  focus: FocusChange[]
  bonusChanges: string[]
  gainedTiers: string[]
  totals?: string
  delta: string
  losses: string[]
  availability?: string
  location: string
  augments: readonly RecommendedAugment[]
}

const typeSensitiveSlots = new Set<GearPlannerSlot>([
  gearPlannerSlots.mainHand,
  gearPlannerSlots.offHand,
  gearPlannerSlots.armor,
  ...gearPlannerPetSlots
])

export function* searchUpgradePaths(
  setup: GearPlannerSetup,
  owner: GearOwner,
  data: GearPlannerData,
  essence: EssenceCraftingData,
  request: PathRequest,
  inventory: TroveInventory,
  hasInventory = inventory.size > 0
) {
  const snapshot = (next: GearPlannerSetup) =>
    loadoutSnapshot(withoutMythicRolls(next), owner, data, essence, request.kind === 'Stat' ? request.objective : undefined, false)
  const before = snapshot(setup)
  const paths: UpgradePath[] = []
  const objectiveName = request.objective.toLowerCase()
  const stat = (entries: typeof before.Stats) =>
    entries.get(request.objective) ?? [...entries].find(([name]) => name.toLowerCase() === objectiveName)?.[1]
  const current = stat(before.Stats)
  const currentTyped = request.bonusType ? before.objectiveBonuses.get(request.bonusType) : undefined
  const goals = request.kind === 'Stat' ? [request.objective] : (setup.character.focusStats ?? [])
  const bonusBaselines = upgradeBonusBaselines(
    before.effectSummaries, goals.length ? new Set(goals.map(recommendationStatKey)) : undefined, request.bonusType
  )
  const candidates = upgradeAugmentCandidates(data.augments, request.augmentMode ?? 'all', inventory)
  const projection = withoutMythicRolls(setup)
  const recommend = createAugmentRecommender(
    projection,
    data,
    candidates,
    request.kind === 'Set tier' || request.kind === 'Set bonuses' ? [] : goals,
    collectRecommendationEffects(projection, essence, data.reforging),
    request.bonusType
  )
  function sameValues(left: typeof before.Stats, right: typeof before.Stats) {
    if (left.size !== right.size) return false
    for (const [name, value] of left) {
      const other = right.get(name)
      if (
        value.text !== other?.text ||
        value.amount !== other.amount ||
        value.unit !== other.unit ||
        value.rounding !== other.rounding
      )
        return false
    }
    return true
  }
  function objectiveGain(after: typeof before) {
    if (request.kind === 'Set bonuses') {
      const gained = [...after.Sets.keys()].filter((tier) => !before.Sets.has(tier)).length
      if (!gained) return
      return {
        gain: after.Sets.size - before.Sets.size,
        delta: gained === 1 ? '1 tier activated' : `${String(gained)} tiers activated`,
        totals: undefined
      }
    }
    if (request.kind === 'Set tier') {
      if (!after.Sets.has(request.objective) || before.Sets.has(request.objective)) return undefined
      return { gain: 1, delta: 'Tier activated', totals: undefined }
    }
    const value = stat(after.Stats)
    if (value?.amount == null || (current && (current.amount == null || current.unit !== value.unit))) return
    const gain = displayedGain(current, value)
    if (gain <= 0) return
    if (request.bonusType) {
      const typed = after.objectiveBonuses.get(request.bonusType)
      if (
        typed?.amount == null ||
        (currentTyped && (currentTyped.amount == null || typed.unit !== currentTyped.unit)) ||
        displayedGain(currentTyped, typed) <= 0
      )
        return
    }
    const totals = (current?.text ?? '0' + (value.unit ?? '')) + ' → ' + value.text
    const delta = formatAmount(gain, value.unit, true)
    return { gain, delta, totals }
  }
  function evaluate(
    next: GearPlannerSetup,
    slot: GearPlannerSlot,
    name: string,
    change: string,
    augments: readonly RecommendedAugment[] = [],
    plain?: typeof before
  ) {
    if (
      next === setup ||
      ownerSlots[owner].some((key) => request.locked.includes(key) && setup.equipment[key] !== next.equipment[key])
    )
      return
    const after = snapshot(next)
    if (
      plain &&
      augments.every(({ augment }) => !augment.setBonus?.length && !augment.clearSecondarySet) &&
      sameValues(after.Stats, plain.Stats) &&
      sameValues(after.Sets, plain.Sets) &&
      sameValues(after.objectiveBonuses, plain.objectiveBonuses)
    )
      return after
    if (request.protectedTiers.some((tier) => !after.Sets.has(tier))) return after
    const focus = focusChanges(setup.character.focusStats ?? [], before.Stats, after.Stats)
    const count = focus.filter((entry) => entry.delta > 0).length
    const improvement =
      request.kind === 'Focus stats'
        ? count
          ? { gain: 0, delta: String(count) + (count === 1 ? ' focus gain' : ' focus gains'), totals: undefined }
          : undefined
        : objectiveGain(after)
    if (!improvement) return after
    const setChanges = comparisonRows(before.Sets, after.Sets)
    const losses = [...setChanges, ...comparisonRows(before.Stats, after.Stats)]
      .filter((row) => row.direction === 'loss')
      .map((row) => row.label + ' ' + row.delta)
    for (const key of ownerSlots[owner]) {
      const displaced = setup.equipment[key]
      if (key !== slot && displaced && !next.equipment[key]) losses.unshift('Unequips ' + displaced.source.name)
    }
    const needs = hasInventory
      ? farmingList(
          next,
          inventory,
          request.character,
          new Set([name, ...augments.map(({ augment }) => augment.name)].map((value) => value.toLowerCase()))
        )
      : []
    const task =
      needs.find((t) => t.status === 'Farm') ??
      needs.find((t) => t.status === 'Check') ??
      needs.find((t) => t.status === 'Collect') ??
      needs[0]
    const equippedType = setup.equipment[slot]?.source.type
    const proposedType = next.equipment[slot]?.source.type
    const native = losses.length ? [] : [...nativeUpgradeBonuses(after.effectSummaries, bonusBaselines)]
    paths.push({
      name,
      slot,
      change,
      setup: next,
      ...improvement,
      nativeUpgrades: request.kind === 'Focus stats' ? 0 : native.length,
      changesItemType:
        typeSensitiveSlots.has(slot) && Boolean(equippedType && proposedType && equippedType !== proposedType),
      focus: markNativeFocus(focus, native),
      bonusChanges: comparisonRows(before.objectiveBonuses, after.objectiveBonuses)
        .filter((row) => row.changed)
        .map((row) => bonusLabel(row.label) + ' ' + row.before + ' → ' + row.after),
      gainedTiers: setChanges.filter((row) => row.direction === 'gain').map((row) => row.label),
      losses,
      availability: hasInventory ? (task?.status ?? 'Check') : undefined,
      location: task ? [task.group, ...task.notes].filter(Boolean).join(' · ') : '',
      augments
    })
    return after
  }
  function* equipmentChanges(slot: GearPlannerSlot, host: GearPlannerItem | null) {
    for (const item of data.itemsBySlot[slot]) {
      if (
        item.id === host?.id ||
        (request.excludeRaidGear && item.source.isRaidItem === true) ||
        item.minimumLevel < setup.minimumLevel ||
        item.minimumLevel > setup.maximumLevel ||
        !characterAllowsItem(setup.character, item)
      )
        continue
      const selection = equipGearPlannerItemInSelection(setup, slot, item)
      if (selection !== setup) {
        const next = { ...setup, ...selection }
        const change = host ? 'Replace ' + host.source.name : 'Equip in empty slot'
        const plain = evaluate(next, slot, item.source.name, change)
        if (plain) {
          const augments = recommend(item)
          if (augments.some(({ augment }) => !plain.augmentIsCovered?.(item, augment))) {
            const augmented = applyRecommendedAugments(next, item, data.reforging, augments)
            if (augmented !== next)
              evaluate(augmented, slot, item.source.name, change + ' with augments', augments, plain)
          }
        }
      }
      yield
    }
  }
  function* socketChanges(slot: GearPlannerSlot, host: GearPlannerItem) {
    const sockets = getEffectiveGearPlannerAugmentSlots(host, setup.reforging[host.id], data.reforging)
    const level = Math.min(setup.maximumLevel, setup.essenceCrafting[host.id]?.minimumLevel ?? host.minimumLevel)
    for (const [index, socket] of sockets.entries()) {
      if (setup.slottedAugments[host.id]?.[index]) continue
      for (const augment of candidates) {
        if (augment.minLevel > level || !isCompatibleGearPlannerAugment(socket, augment)) continue
        const selection = setGearPlannerSlottedAugment(setup, host.id, index, augment, sockets)
        evaluate(
          { ...setup, ...selection },
          slot,
          augment.name,
          host.source.name + ' · ' + socket.augmentType + ' socket ' + String(index + 1)
        )
        yield
      }
    }
  }
  for (const slot of ownerSlots[owner]) {
    if (request.locked.includes(slot)) continue
    const host = setup.equipment[slot]
    yield* equipmentChanges(slot, host)
    if (host && candidates.length) yield* socketChanges(slot, host)
  }
  return paths.sort(
    (a, b) =>
      (request.kind === 'Set bonuses' ? b.gain - a.gain || b.gainedTiers.length - a.gainedTiers.length : 0) ||
      Number(a.changesItemType) - Number(b.changesItemType) ||
      b.nativeUpgrades - a.nativeUpgrades ||
      b.gain - a.gain ||
      compareFocus(a.focus, b.focus) ||
      a.losses.length - b.losses.length ||
      a.name.localeCompare(b.name)
  )
}
