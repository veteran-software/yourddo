import { useEffect, useMemo, useRef, useState } from 'react'
import { createAugmentRecommender } from './augmentRecommendations'
import type { GearPlannerEffectSource } from './effects'
import { createBrowserFocusRanker, eligibleFocusCandidates } from './focusStats'
import type { FocusRankingRequest, FocusRankingScore } from './focusRanking.worker'
import type { GearPlannerAugment, GearPlannerData, GearPlannerItem } from './gearPlanner.types'
import { isGearPlannerSentientWeapon } from './filigrees'
import { isMythicCraftEffect, withoutMythicRolls } from './mythicCrafting'
import { createEmptyGearPlannerEquipment, type GearPlannerCandidate } from './planner'
import { equipmentWithReforgedSets, getEffectiveGearPlannerAugmentSlots } from './reforging'
import type { GearPlannerSetup } from './setups'

function compactItem(item: GearPlannerItem, setup: GearPlannerSetup, data: GearPlannerData): GearPlannerItem {
  const {
    name,
    type,
    blockedSlots,
    artifactType,
    enchantments,
    baseStats,
    blockingEffects,
    setBonus,
    catalogId,
    exclusive
  } = item.source
  return {
    id: item.id,
    slot: item.slot,
    sourceFile: item.sourceFile,
    minimumLevel: setup.essenceCrafting[item.id]?.minimumLevel ?? item.minimumLevel,
    crafts: item.crafts?.filter((craft) => craft.setName).map((craft) => ({ ...craft, augmentSlot: undefined })),
    source: {
      name,
      type,
      blockedSlots,
      artifactType,
      enchantments,
      baseStats,
      blockingEffects,
      setBonus,
      catalogId,
      exclusive,
      acceptsSentience: isGearPlannerSentientWeapon(item),
      augments: getEffectiveGearPlannerAugmentSlots(item, setup.reforging[item.id], data.reforging)
    }
  }
}

export function useBrowserFocusRank({
  candidates: allCandidates,
  focusFirst,
  setup: equippedSetup,
  augments,
  data,
  effects: equippedEffects
}: {
  candidates: readonly GearPlannerCandidate[]
  focusFirst: boolean
  setup: GearPlannerSetup
  augments: readonly GearPlannerAugment[]
  data: GearPlannerData
  effects: readonly GearPlannerEffectSource[]
}) {
  const setup = useMemo(() => withoutMythicRolls(equippedSetup), [equippedSetup])
  const effects = useMemo(() => equippedEffects.filter((source) => !isMythicCraftEffect(source)), [equippedEffects])
  const names = setup.character.focusStats
  const candidates = useMemo(
    () => (focusFirst && names?.length ? eligibleFocusCandidates(allCandidates, setup.equipment) : allCandidates),
    [allCandidates, focusFirst, names, setup.equipment]
  )
  const ranker = useMemo(() => {
    let recommend: ReturnType<typeof createAugmentRecommender> | undefined
    return createBrowserFocusRanker(
      names ?? [],
      (item) => {
        recommend ??= createAugmentRecommender(setup, data, augments, names ?? [], effects)
        return recommend(item)
      },
      setup,
      effects
    )
  }, [setup, data, augments, names, effects])
  const [failedRanker, setFailedRanker] = useState<typeof ranker>()
  const [revision, setRevision] = useState(0)
  const worker = useRef<Worker | undefined>(undefined)
  // Narrow searches cost less than transferring their candidates to a worker.
  const useWorker = typeof Worker === 'function' && failedRanker !== ranker && candidates.length >= 500
  const pending = Boolean(
    focusFirst && names?.length && useWorker && candidates.some(({ item }) => !ranker.scores.has(item))
  )
  useEffect(
    () => () => {
      worker.current?.terminate()
      worker.current = undefined
    },
    [ranker]
  )
  useEffect(() => {
    if (!pending || !names?.length || worker.current) return
    const missing = candidates.filter(({ item }) => !ranker.scores.has(item))
    function finish() {
      worker.current?.terminate()
      worker.current = undefined
    }
    function fallback() {
      finish()
      setFailedRanker(ranker)
    }
    try {
      const job = new Worker(new URL('./focusRanking.worker.ts', import.meta.url), { type: 'module' })
      worker.current = job
      job.onmessage = ({ data: scores }: MessageEvent<FocusRankingScore[]>) => {
        if (worker.current !== job) return
        scores.forEach(({ augments: choices, ...score }, index) => {
          ranker.scores.set(missing[index].item, {
            ...score,
            augments: choices.map((choice) => ({ ...choice, augment: augments[choice.augment] }))
          })
        })
        finish()
        setRevision((previous) => previous + 1)
      }
      job.onerror = job.onmessageerror = () => {
        if (worker.current === job) fallback()
      }
      const equipment = createEmptyGearPlannerEquipment()
      for (const item of Object.values(equipmentWithReforgedSets(setup.equipment, setup.reforging, data.reforging))) {
        if (item) equipment[item.slot] = compactItem(item, setup, data)
      }
      const request: FocusRankingRequest = {
        setup: {
          equipment,
          maximumLevel: setup.maximumLevel,
          importedCharacter: setup.importedCharacter,
          slottedFiligrees: setup.slottedFiligrees,
          slottedAugments: setup.slottedAugments,
          essenceCrafting: {},
          reforging: {}
        },
        sets: { standardSets: data.standardSets, filigreeSetDefinitionByName: data.filigreeSetDefinitionByName },
        items: missing.map(({ item }) => compactItem(item, setup, data)),
        augments: augments.map(
          ({ name, augmentType, slotTypes, minLevel, effectsAdded, setBonus, clearSecondarySet }, id) => ({
            name,
            augmentType,
            slotTypes,
            minLevel,
            effectsAdded,
            setBonus,
            clearSecondarySet,
            source: { id }
          })
        ),
        names,
        effects
      }
      job.postMessage(request)
    } catch {
      fallback()
    }
  }, [augments, candidates, effects, names, pending, ranker, data, revision, setup])

  const results = useMemo(
    () => (pending ? [] : ranker.rank(candidates, focusFirst)),
    [candidates, focusFirst, pending, ranker]
  )
  return { results, pending }
}
