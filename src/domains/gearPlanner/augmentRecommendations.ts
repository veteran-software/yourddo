import {
  collectSelectedGearPlannerAugments,
  gearPlannerAugmentIdentity,
  isCompatibleGearPlannerAugment
} from './augments'
import { combinedLoadoutEffects, type ImportedCharacter } from './importedCharacter'
import { ownerSlots, slotOwner } from './character'
import { displayedGain, formatAmount } from './effectAmounts'
import {
  aggregateEffectSummary,
  augmentEffectId,
  collectEquippedEffects,
  effectAmount,
  isSummingBonusType,
  matchesAugmentAttackForm,
  normalizeBonusType,
  normalizeEffectName,
  type GearPlannerEffectSource
} from './effects'
import type {
  GearPlannerAugment,
  GearPlannerAugmentSlot,
  GearPlannerData,
  GearPlannerEffect,
  GearPlannerItem
} from './gearPlanner.types'
import { loadoutSets, loadoutSnapshot, statValue } from './loadoutComparison'
import { upgradeBonusBaselines, nativeUpgradeBonuses } from './nativeUpgradeBonuses'
import {
  createEmptyGearPlannerEquipment,
  equipGearPlannerItem,
  hasOtherGearPlannerMinorArtifact,
  setGearPlannerSlottedAugment,
  type GearPlannerEquipment
} from './planner'
import {
  getEffectiveGearPlannerAugmentSlots,
  getEffectiveGearPlannerAugmentSlotsByItem,
  type GearPlannerReforgingData
} from './reforging'
import { collectActiveSetEffectSources } from './sets'
import type { GearPlannerSetup } from './setups'
import { objectiveEffect } from './statObjectives'
import type { EssenceCraftingData } from '../essenceCrafting/essenceCrafting.types'

export interface AugmentSelection {
  focusGain?: string
  index: number
  socket: GearPlannerAugmentSlot
  augment: GearPlannerAugment
}

export interface RecommendedAugment extends AugmentSelection {
  effects: readonly GearPlannerEffect[]
}

export const recommendationStatKey = (name: string) => normalizeEffectName(objectiveEffect({ name }).name)

function recommendationSource(raw: GearPlannerEffect, category: GearPlannerEffectSource['category'], id: string) {
  const effect = objectiveEffect(raw)
  return {
    id,
    category,
    effect,
    normalizedName: normalizeEffectName(effect.name),
    normalizedBonusType: normalizeBonusType(effect.bonus),
    comparisonValue: effectAmount(effect)
  }
}

export function recommendationStats(sources: readonly GearPlannerEffectSource[]) {
  return new Map(aggregateEffectSummary(sources).map((row) => [row.normalizedName, statValue(row, true)]))
}

export function itemRecommendationSources(
  item: GearPlannerItem,
  keys: ReadonlySet<string> | undefined,
  augments: readonly RecommendedAugment[] = []
) {
  const base = item.source.enchantments ?? []
  const effects = [
    ...base.map((effect, index) => recommendationSource(effect, 'equipped-item', 'item:' + index.toString())),
    ...augments.flatMap(({ index, effects: augmentEffects }) =>
      augmentEffects.map((effect, order) =>
        recommendationSource(effect, 'augment', `augment:${index.toString()}:${order.toString()}`)
      )
    )
  ]
  return effects.filter(({ effect, normalizedName }) => !effect.displayOnly && (!keys || keys.has(normalizedName)))
}

export function collectRecommendationEffects(
  setup: GearPlannerSetup,
  essence: EssenceCraftingData,
  reforging: GearPlannerReforgingData
) {
  return collectEquippedEffects(setup.equipment, setup.slottedAugments, setup.slottedFiligrees, setup.slottedCurses, {
    essenceData: essence,
    essenceCrafting: setup.essenceCrafting,
    reforgingData: reforging,
    reforging: setup.reforging
  })
}

export type AugmentRecommendationSetup = Pick<
  GearPlannerSetup,
  | 'equipment'
  | 'slottedAugments'
  | 'slottedFiligrees'
  | 'maximumLevel'
  | 'essenceCrafting'
  | 'reforging'
  | 'importedCharacter'
>

function itemAugmentLevel(setup: AugmentRecommendationSetup, item: GearPlannerItem) {
  return Math.min(setup.maximumLevel, setup.essenceCrafting[item.id]?.minimumLevel ?? item.minimumLevel)
}

export function applyRecommendedAugments(
  setup: GearPlannerSetup,
  item: GearPlannerItem,
  reforging: GearPlannerReforgingData,
  augments: readonly AugmentSelection[]
): GearPlannerSetup {
  const equipped = setup.equipment[item.slot]
  if (equipped?.id !== item.id) return setup
  item = equipped
  const slots = getEffectiveGearPlannerAugmentSlots(item, setup.reforging[item.id], reforging)
  const level = itemAugmentLevel(setup, item)
  let next = setup
  for (const { index, augment } of augments) {
    if (augment.minLevel > level || next.slottedAugments[item.id]?.[index]) continue
    const selection = setGearPlannerSlottedAugment(next, item.id, index, augment, slots)
    if (selection !== next) next = { ...next, ...selection }
  }
  return next
}

export function focusAbilityInputs(character: ImportedCharacter | undefined, keys: Set<string>) {
  const inputs = new Set<string>()
  function include(stat: string, abilities: readonly string[]) {
    if (keys.has(recommendationStatKey(stat)))
      for (const ability of abilities) inputs.add(recommendationStatKey(ability))
  }
  for (const row of character?.abilityModifiers ?? []) include(row.stat, [row.ability])
  if (character?.core) {
    include(
      'Maximum Spell Points',
      character.core.casters.flatMap((c) => c.abilities)
    )
    include('Maximum Ki', character.core.kiAbilities)
    include('Armor Class', ['Dexterity', ...character.core.centeredAbilities])
  }
  return inputs
}

function augmentScoring(
  augments: readonly GearPlannerAugment[],
  names: readonly string[],
  loadoutEffects: readonly GearPlannerEffectSource[],
  bonusType?: string,
  character?: ImportedCharacter
) {
  const labels = new Map(names.map((name) => [recommendationStatKey(name), name]))
  const priorities = [...labels.keys()]
  const keys = new Set(priorities)
  const inputs = focusAbilityInputs(bonusType ? undefined : character, keys)
  const needsCharacter =
    inputs.size > 0 ||
    (character?.untrainedSkills?.some((name) => keys.has(recommendationStatKey(name))) ?? false) ||
    character?.modifiers.some(({ stat, bonus }) => bonus && keys.has(recommendationStatKey(stat)))
  const priorityIndex = new Map(priorities.map((key, index) => [key, index]))
  const retained: GearPlannerEffectSource[] = loadoutEffects.flatMap((source) => {
    const effect = recommendationSource(source.effect, source.category, source.id)
    return !effect.effect.displayOnly && (inputs.size > 0 || keys.has(effect.normalizedName))
      ? [{ ...source, ...effect }]
      : []
  })
  const catalog = augments.flatMap((augment) => {
    const effects = augment.effectsAdded.filter((effect) => !effect.displayOnly)
    const matching = effects.flatMap((effect, index) => {
      const source = recommendationSource(effect, 'augment', index.toString())
      const priority = priorityIndex.get(source.normalizedName)
      return priority !== undefined && (!bonusType || source.normalizedBonusType === bonusType)
        ? [{ ...source, priority }]
        : []
    })
    const indirect = effects.some((effect) => inputs.has(recommendationStatKey(effect.name)))
    return indirect || matching.some(({ comparisonValue }) => comparisonValue > 0)
      ? [{ augment, byStat: Map.groupBy(matching, (source) => source.priority) }]
      : []
  })
  const values = (sources: readonly GearPlannerEffectSource[]) => {
    const stats = recommendationStats(sources)
    return priorities.map((key) => stats.get(key))
  }
  const projected = new WeakMap<readonly GearPlannerEffectSource[], Map<string, ReturnType<typeof statValue>>>()
  function bestAugment(
    options: typeof catalog,
    baseline: readonly GearPlannerEffectSource[],
    baselineValues: ReturnType<typeof values>,
    item: GearPlannerItem,
    equipment: GearPlannerEquipment,
    current = baselineValues
  ) {
    const byStat = Map.groupBy(baseline, (source) => source.normalizedName)
    const retainedStats = priorities.map((key) => {
      const sources = byStat.get(key) ?? []
      // Only the values, units and Prowess item identities influence the stat summary.
      const signature = JSON.stringify(
        sources.map((source) => [
          source.effect.name,
          source.effect.modifier,
          source.effect.calculationValue,
          source.effect.roundToNearest,
          source.normalizedBonusType,
          source.comparisonValue,
          source.filigreeType === 71 ? [source.itemId] : undefined
        ])
      )
      return { sources, signature }
    })
    let best:
      { augment: GearPlannerAugment; sources: GearPlannerEffectSource[]; values: ReturnType<typeof values> } | undefined
    for (const { augment, byStat: additions } of options) {
      const next = baselineValues.slice()
      const sources: GearPlannerEffectSource[] = []
      for (const [index, group] of additions) {
        const eligible = group.every(({ effect }) => matchesAugmentAttackForm(effect, item, equipment))
          ? group
          : group.filter(({ effect }) => matchesAugmentAttackForm(effect, item, equipment))
        if (!eligible.length) continue
        const stat = retainedStats[index]
        let scores = projected.get(group)
        if (!scores) {
          scores = new Map()
          projected.set(group, scores)
        }
        const key = eligible === group ? stat.signature : undefined
        let score = key === undefined ? undefined : scores.get(key)
        if (!score) {
          score = statValue(aggregateEffectSummary([...stat.sources, ...eligible])[0], true)
          if (key !== undefined) scores.set(key, score)
        }
        next[index] = score
        sources.push(...eligible)
      }
      const change = firstFocusChange(best?.values ?? current, next)
      if (change && change.delta > 0) best = { augment, sources, values: next }
    }
    return best
  }
  return { catalog, keys, retained, values, bestAugment, needsCharacter }
}

function firstFocusChange(before: readonly (ReturnType<typeof statValue> | undefined)[], after: typeof before) {
  for (const [index, next] of after.entries()) {
    const previous = before[index]
    const delta = displayedGain(previous, next)
    if (delta) return { index, delta, unit: next?.unit ?? previous?.unit }
  }
}

export function createSocketRecommendation(
  item: GearPlannerItem,
  index: number,
  setup: GearPlannerSetup,
  data: GearPlannerData,
  essence: EssenceCraftingData
) {
  const names = setup.character.focusStats ?? []
  const slots = getEffectiveGearPlannerAugmentSlots(item, setup.reforging[item.id], data.reforging)
  const cache = new Map<GearPlannerAugment | null, (ReturnType<typeof statValue> | undefined)[]>()
  function scores(augment: GearPlannerAugment | null) {
    const cached = cache.get(augment)
    if (cached) return cached
    const selection = setGearPlannerSlottedAugment(setup, item.id, index, augment, slots)
    const snapshot = loadoutSnapshot({ ...setup, ...selection }, slotOwner(item.slot), data, essence, undefined, false)
    const stats = new Map([...snapshot.Stats].map(([label, value]) => [recommendationStatKey(label), value]))
    const values = names.map((name) => stats.get(recommendationStatKey(name)))
    cache.set(augment, values)
    return values
  }
  return (augments: readonly GearPlannerAugment[]) => {
    if (!names.length) return { detail: 'Set Focus Stats in Character Setup to get augment recommendations.' }
    const selected = setup.slottedAugments[item.id]?.[index] ?? null
    const current = scores(selected)
    const selectedId = selected && gearPlannerAugmentIdentity(selected)
    let best: GearPlannerAugment | undefined
    let highest = current
    for (const augment of augments) {
      if (selectedId === gearPlannerAugmentIdentity(augment)) continue
      const next = scores(augment)
      if ((firstFocusChange(highest, next)?.delta ?? 0) > 0) {
        best = augment
        highest = next
      }
    }
    const change = firstFocusChange(current, highest)
    if (best && change) {
      return {
        value: gearPlannerAugmentIdentity(best),
        detail: formatAmount(change.delta, change.unit, true) + ' ' + names[change.index] + ' for your loadout'
      }
    }
    return {
      detail: selected
        ? 'No upgrade over the slotted augment for your Focus Stats.'
        : 'No Focus Stat gains among these results.'
    }
  }
}

export function createAugmentRecommender(
  setup: AugmentRecommendationSetup,
  data: Parameters<typeof loadoutSets>[2],
  augments: readonly GearPlannerAugment[],
  names: readonly string[],
  loadoutEffects: readonly GearPlannerEffectSource[],
  bonusType?: string
) {
  if (!names.length || !augments.length) return (_item: GearPlannerItem): RecommendedAugment[] => []
  const { catalog, keys, retained, values, bestAugment, needsCharacter } = augmentScoring(
    augments,
    names,
    loadoutEffects,
    bonusType,
    setup.importedCharacter
  )
  const retainedByOwner = Map.groupBy(retained, ({ slot }) => slotOwner(slot ?? ''))
  const bonusBaselinesByOwner = new Map(
    (Object.keys(ownerSlots) as ReturnType<typeof slotOwner>[]).map((owner) => [
      owner, upgradeBonusBaselines(aggregateEffectSummary(retainedByOwner.get(owner) ?? []), keys, bonusType)
    ])
  )
  // A weapon swap can activate an already slotted augment that was absent from the current totals.
  const scopedEffects = collectSelectedGearPlannerAugments(
    setup.equipment,
    setup.slottedAugments,
    getEffectiveGearPlannerAugmentSlotsByItem(setup.equipment, setup.reforging, data.reforging)
  ).flatMap(({ item: host, augmentSlot, augment, slotIndex }) => {
    if (augment.presentation && !isCompatibleGearPlannerAugment(augmentSlot, augment)) return []
    return augment.effectsAdded.flatMap((effect, index) =>
      effect.attackForms?.length && !effect.displayOnly
        ? [
            {
              ...recommendationSource(effect, 'augment', augmentEffectId(host.id, slotIndex, index)),
              itemId: host.id,
              slot: host.slot,
              host
            }
          ]
        : []
    )
  })
  const compatible = new Map<string, { options: typeof catalog; levels: Map<number, typeof catalog> }>()

  const socketOptions = (socket: GearPlannerAugmentSlot, level: number) => {
    const key = JSON.stringify([socket.augmentType, socket.slotTypes])
    let socketIndex = compatible.get(key)
    if (!socketIndex) {
      socketIndex = {
        options: catalog.filter(({ augment }) => isCompatibleGearPlannerAugment(socket, augment)),
        levels: new Map()
      }
      compatible.set(key, socketIndex)
    }
    const cached = socketIndex.levels.get(level)
    if (cached) return cached
    const options = socketIndex.options.filter(({ augment }) => augment.minLevel <= level)
    socketIndex.levels.set(level, options)
    return options
  }

  function projectedLoadout(item: GearPlannerItem, equipment: GearPlannerEquipment) {
    const owner = slotOwner(item.slot)
    const character = needsCharacter && owner === 'Character' ? setup.importedCharacter : undefined
    const ownerEquipment = createEmptyGearPlannerEquipment()
    for (const slot of ownerSlots[owner]) ownerEquipment[slot] = equipment[slot]
    const equippedIds = new Set(Object.values(ownerEquipment).map((gear) => gear?.id))
    const setSources = (slotted: AugmentRecommendationSetup['slottedAugments']) =>
      collectActiveSetEffectSources(loadoutSets(ownerEquipment, { ...setup, slottedAugments: slotted }, data))
        .filter((source) => !source.effect.displayOnly)
        .map((source) => ({ ...source, ...recommendationSource(source.effect, source.category, source.id) }))
    const gear = retained.filter(
      (source) =>
        source.itemId &&
        equippedIds.has(source.itemId) &&
        !(source.category === 'augment' && source.effect.attackForms?.length)
    )
    for (const source of scopedEffects) {
      if (equippedIds.has(source.itemId) && matchesAugmentAttackForm(source.effect, source.host, equipment))
        gear.push(source)
    }
    if (setup.equipment[item.slot]?.id !== item.id)
      gear.push(
        ...itemRecommendationSources(item, character ? undefined : keys).map((source) => ({
          ...source,
          itemId: item.id,
          slot: item.slot
        }))
      )
    const score = (sources: GearPlannerEffectSource[]) =>
      values(character ? combinedLoadoutEffects(sources, character, equipment, owner) : sources)
    return { gear, score, setSources, character }
  }

  return (item: GearPlannerItem): RecommendedAugment[] => {
    if (!catalog.length) return []
    const equipped = setup.equipment[item.slot]
    if (equipped?.id === item.id) item = equipped
    const slots = getEffectiveGearPlannerAugmentSlots(item, setup.reforging[item.id], data.reforging)
    const level = itemAugmentLevel(setup, item)
    const open = slots
      .map((socket, index) => ({ socket, index, options: socketOptions(socket, level) }))
      .filter(({ index, options }) => !setup.slottedAugments[item.id]?.[index] && options.length > 0)
      .sort((a, b) => a.options.length - b.options.length)
    if (!open.length || hasOtherGearPlannerMinorArtifact(setup.equipment, item.slot, item)) return []
    const equipment = equipGearPlannerItem(setup.equipment, item.slot, item)
    if (equipment[item.slot]?.id !== item.id) return []
    const { gear, score, setSources, character } = projectedLoadout(item, equipment)
    let slottedAugments = setup.slottedAugments
    let activeSets = setSources(slottedAugments)
    const recommendations: RecommendedAugment[] = []
    let current = score([...gear, ...activeSets])
    const bonusBaselines = bonusBaselinesByOwner.get(slotOwner(item.slot))
    const covered = bonusBaselines?.size
      ? [...nativeUpgradeBonuses(aggregateEffectSummary([...gear, ...activeSets]), bonusBaselines)]
          .filter(({ type }) => !isSummingBonusType(type))
      : []

    function preservesNative(augment: GearPlannerAugment) {
      return !augment.effectsAdded.some((effect) =>
        !effect.displayOnly && matchesAugmentAttackForm(effect, item, equipment) &&
        covered.some(({ name, type, amount }) =>
          name === recommendationStatKey(effect.name) &&
          type === normalizeBonusType(effect.bonus) && amount < effectAmount(effect)
        )
      )
    }

    function withAugment(index: number, augment: GearPlannerAugment) {
      return { ...slottedAugments, [item.id]: { ...slottedAugments[item.id], [index]: augment } }
    }
    function bestForSocket(index: number, options: typeof catalog) {
      const baseline = [...gear, ...activeSets]
      let best = character
        ? undefined
        : bestAugment(
            options.filter(({ augment }) => !augment.setBonus?.length),
            baseline,
            current,
            item,
            equipment
          )
      for (const { augment } of options) {
        if (!character && !augment.setBonus?.length) continue
        const sources = augment.effectsAdded
          .filter((effect) => !effect.displayOnly && matchesAugmentAttackForm(effect, item, equipment))
          .map((effect, i) => ({
            ...recommendationSource(effect, 'augment', String(index) + ':' + String(i)),
            itemId: item.id,
            slot: item.slot
          }))
        const sets = augment.setBonus?.length ? setSources(withAugment(index, augment)) : activeSets
        const next = score([...gear, ...sets, ...sources])
        if ((firstFocusChange(best?.values ?? current, next)?.delta ?? 0) > 0) best = { augment, sources, values: next }
      }
      return best
    }

    for (const { index, socket, options } of open) {
      const best = bestForSocket(index, covered.length ? options.filter(({ augment }) => preservesNative(augment)) : options)
      if (!best) continue
      gear.push(...best.sources)
      if (best.augment.setBonus?.length) {
        slottedAugments = withAugment(index, best.augment)
        activeSets = setSources(slottedAugments)
      }
      const gain = firstFocusChange(current, best.values)
      current = best.values
      recommendations.push({
        ...(gain && { focusGain: formatAmount(gain.delta, gain.unit, true) + ' ' + names[gain.index] }),
        index,
        socket,
        augment: best.augment,
        effects: best.augment.effectsAdded.filter(
          (effect) => !effect.displayOnly && matchesAugmentAttackForm(effect, item, equipment)
        )
      })
    }
    return recommendations.sort((a, b) => a.index - b.index)
  }
}
