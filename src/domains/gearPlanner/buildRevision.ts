import { useEffect, useState } from 'react'
import type { DataRevision } from '../../shared/data/loadDataset'
import { combinedLoadoutEffects } from './importedCharacter'
import { slotOwner } from './character'
import { aggregateEffectSummary, type GearPlannerEffectSource } from './effects'
import { statValue, comparisonRows } from './loadoutComparison'
import { collectActiveSetEffectSources, formatGearPlannerSetEffect, type GearPlannerSetState } from './sets'
import type { GearPlannerSetup } from './setups'

export const revisionSections = ['Stats', 'Equipment', 'Augments', 'Set tiers'] as const
type Section = (typeof revisionSections)[number]
type Entry = ReturnType<typeof statValue>
interface BuildSnapshot {
  revision: DataRevision
  sections: Record<Section, [string, Entry][]>
}
interface BuildHistory {
  latest: BuildSnapshot
  comparison?: { before: BuildSnapshot; after: BuildSnapshot }
}

// Persisted snapshots use UTF-16 order so a locale change cannot appear as a gear change.
function compareEffectLabels(a: string, b: string) {
  if (a === b) return 0
  return a < b ? -1 : 1
}

export function buildSnapshot(
  revision: DataRevision,
  setup: Pick<GearPlannerSetup, 'equipment' | 'slottedAugments' | 'importedCharacter'>,
  effects: readonly GearPlannerEffectSource[],
  sets: Record<string, GearPlannerSetState>
): BuildSnapshot {
  const sections: BuildSnapshot['sections'] = { Stats: [], Equipment: [], Augments: [], 'Set tiers': [] }
  const effectsBySlot = Map.groupBy(effects, (effect) => effect.slot)
  for (const item of Object.values(setup.equipment)) {
    if (!item) continue
    const sourceEffects = effectsBySlot.get(item.slot) ?? []
    const itemEffects = sourceEffects.filter((source) => source.category !== 'augment')
    sections.Equipment.push([item.slot, { text: [item.source.name, ...effectLabels(itemEffects)].join('\n') }])
    for (const [index, augment] of Object.entries(setup.slottedAugments[item.id] ?? {})) {
      const augmentEffects = sourceEffects.filter((source) => source.augmentSlotIndex === Number(index))
      sections.Augments.push([
        item.slot + ' · Socket ' + String(Number(index) + 1),
        { text: [augment.name, ...effectLabels(augmentEffects)].join('\n') }
      ])
    }
  }
  for (const [owner, state] of Object.entries(sets)) {
    const ownerLabel = owner === 'Character' ? '' : owner + ' · '
    const sources = effects.filter((effect) => effect.slot && slotOwner(effect.slot) === owner)
    const all = [...sources, ...collectActiveSetEffectSources(state)]
    const combined =
      owner === 'Character' ? combinedLoadoutEffects(all, setup.importedCharacter, setup.equipment, owner) : all
    for (const summary of aggregateEffectSummary(combined)) {
      sections.Stats.push([ownerLabel + summary.name, statValue(summary)])
    }
    sections['Set tiers'].push(...setTierEntries(state, ownerLabel))
  }
  for (const section of revisionSections) sections[section].sort(([a], [b]) => a.localeCompare(b))
  return { revision, sections }
}

function setTierEntries(state: GearPlannerSetState, ownerLabel: string): BuildSnapshot['sections']['Set tiers'] {
  const entries: BuildSnapshot['sections']['Set tiers'] = []
  for (const set of state.sets) {
    const first = set.memberships[0]
    const label = ownerLabel + set.name + (set.category === 'filigree' ? ' (Filigree)' : '')
    // Numeric definition keys disambiguate set variants that share a name.
    const setId = first.setId
    const alternate = state.sets.some(
      (other) => other !== set && other.name === set.name && other.category === set.category
    )
    const key = setId !== undefined ? label + ' #' + String(setId) : label
    const tiers = set.thresholds
      .toSorted((a, b) => a.threshold - b.threshold)
      .map((tier) => {
        const requirement =
          tier.requirement ??
          (tier.requiredItemId === undefined ? '' : 'Requires ' + (tier.requiredItemName ?? 'a specific set item'))
        const title =
          String(tier.threshold) +
          '-piece · ' +
          (tier.isActive ? 'Active' : 'Inactive') +
          (requirement ? ' · ' + requirement : '')
        return [title, ...tier.effects.map(formatGearPlannerSetEffect).sort(compareEffectLabels)].join('\n')
      })
    entries.push([key, { label: alternate ? label + ' (' + first.itemName + ')' : label, text: tiers.join('\n\n') || 'No published tiers' }])
  }
  return entries
}

function effectLabels(effects: readonly GearPlannerEffectSource[]) {
  return effects.map(({ effect }) => formatGearPlannerSetEffect(effect)).sort(compareEffectLabels)
}

export function trackBuildSnapshot(history: BuildHistory | undefined, current: BuildSnapshot): BuildHistory {
  if (!history) return { latest: current }
  const { revision } = history.latest
  if (revision.gameVersion !== current.revision.gameVersion || revision.dataVersion !== current.revision.dataVersion) {
    return { latest: current, comparison: { before: history.latest, after: current } }
  }
  return { ...history, latest: current }
}

export function buildRevisionChanges(before: BuildSnapshot, after: BuildSnapshot, section: Section) {
  function entries(snapshot: BuildSnapshot, other: BuildSnapshot) {
    const rows = snapshot.sections[section]
    if (section !== 'Set tiers') return new Map(rows)
    const variants = Map.groupBy(other.sections[section], ([key]) => key.replace(/ #\d+$/, ''))
    const itemNames = snapshot.sections.Equipment.map(([, entry]) => entry.text.split('\n')[0])
    return new Map(rows.map(([key, value]) => {
      // Older snapshots used the bare name when only one variant was equipped.
      const peers = variants.get(key) ?? []
      const matches = peers.length > 1
        ? peers.filter(([, entry]) => itemNames.some(name => entry.label === key + ' (' + name + ')'))
        : peers
      const identity = matches.length === 1 ? matches[0][0] : key
      return [identity, {
        ...value,
        label: value.label ?? key.replace(/ #\d+$/, ''),
        text: value.text.replace(/(?: · )? · Requires item #\d+/g, ' · Requires a specific set item')
      }] as const
    }))
  }
  return comparisonRows(entries(before, after), entries(after, before)).filter(row => row.changed)
}

function validSnapshot(value: unknown): value is BuildSnapshot {
  if (value === null || typeof value !== 'object') return false
  const snapshot = value as Partial<BuildSnapshot>
  const sections = snapshot.sections
  return (
    typeof snapshot.revision?.gameVersion === 'string' &&
    typeof snapshot.revision.dataVersion === 'number' &&
    sections !== undefined &&
    sections !== null &&
    revisionSections.every((section) => {
      const entries = sections[section]
      return (
        Array.isArray(entries) &&
        entries.every(
          (entry) => Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1]?.text === 'string'
        )
      )
    })
  )
}

function readHistory(raw: string | null): BuildHistory | undefined {
  if (raw === null) return undefined
  try {
    const history = JSON.parse(raw) as Partial<BuildHistory> | null
    if (!validSnapshot(history?.latest)) return undefined
    if (history.comparison && validSnapshot(history.comparison.before) && validSnapshot(history.comparison.after)) {
      return { latest: history.latest, comparison: history.comparison }
    }
    return { latest: history.latest }
  } catch {
    return undefined
  }
}

export function useBuildRevision(
  revision: DataRevision | undefined,
  setup: GearPlannerSetup,
  effects: readonly GearPlannerEffectSource[],
  sets: Record<string, GearPlannerSetState>
) {
  const key = 'yourddo:gear-planner:build-revision:v1:' + setup.id
  const { equipment, slottedAugments, importedCharacter } = setup
  const [report, setReport] = useState<{
    key: string
    comparison?: NonNullable<BuildHistory['comparison']>
    error?: boolean
  }>()

  useEffect(() => {
    if (!revision) return
    try {
      const raw = window.localStorage.getItem(key)
      const previous = readHistory(raw)
      if (!previous && !importedCharacter && !Object.values(equipment).some(Boolean)) {
        setReport((current) => (current?.key === key && !current.error && !current.comparison ? current : { key }))
        return
      }
      const history = trackBuildSnapshot(
        previous,
        buildSnapshot(revision, { equipment, slottedAugments, importedCharacter }, effects, sets)
      )
      const next = JSON.stringify(history)
      if (next !== raw) window.localStorage.setItem(key, next)
      setReport((current) =>
        current?.key === key &&
        !current.error &&
        JSON.stringify(current.comparison) === JSON.stringify(history.comparison)
          ? current
          : {
              key,
              comparison: history.comparison
            }
      )
    } catch {
      setReport({ key, error: true })
    }
  }, [revision, key, equipment, slottedAugments, importedCharacter, effects, sets])

  return report?.key === key ? report : undefined
}
