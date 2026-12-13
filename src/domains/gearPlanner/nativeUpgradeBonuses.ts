import { isSummingBonusType, type GearPlannerEffectSummary, type GearPlannerEffectSummaryGroup } from './effects'

interface BonusBaseline {
  total: number
  bonuses: Map<string, number>
  allowNew: boolean
  type?: string
}

export function upgradeBonusBaselines(
  summaries: readonly GearPlannerEffectSummary[],
  names?: ReadonlySet<string>,
  bonusType?: string
) {
  const tracked = new Map<string, BonusBaseline>()
  for (const summary of summaries) {
    if (names && !names.has(summary.normalizedName)) continue
    const bonuses = new Map(
      summary.groups
        .filter(
          ({ bonusType: groupType, effectiveValue, entries }) =>
            (!bonusType || bonusType === groupType) &&
            effectiveValue > 0 &&
            entries.some((entry) => entry.isEffective && entry.category !== 'character')
        )
        .map(({ bonusType: groupType, effectiveValue }) => [groupType, effectiveValue])
    )
    if (bonuses.size || names?.has(summary.normalizedName))
      tracked.set(summary.normalizedName, {
        total: summary.total,
        bonuses,
        allowNew: names?.has(summary.normalizedName) ?? false,
        type: bonusType
      })
  }
  for (const name of names ?? []) {
    if (!tracked.has(name)) tracked.set(name, { total: 0, bonuses: new Map(), allowNew: true, type: bonusType })
  }
  return tracked
}

export function nativeUpgradeFloor(baseline: BonusBaseline | undefined, type: string) {
  if (!baseline || (baseline.type && baseline.type !== type)) return undefined
  return baseline.bonuses.get(type) ?? (baseline.allowNew ? 0 : undefined)
}

function effectiveNativeBonus(group: GearPlannerEffectSummaryGroup) {
  const native = group.entries.filter((entry) => entry.category === 'equipped-item' && entry.isEffective)
  return isSummingBonusType(group.bonusType)
    ? native.reduce((sum, entry) => sum + entry.comparisonValue, 0)
    : (native[0]?.comparisonValue ?? 0)
}

export function* nativeUpgradeBonuses(
  summaries: readonly GearPlannerEffectSummary[],
  bonusBaselines: ReturnType<typeof upgradeBonusBaselines>
) {
  if (!bonusBaselines.size) return
  for (const summary of summaries) {
    const old = bonusBaselines.get(summary.normalizedName)
    if (!old || summary.requiresTraining || summary.total < old.total) continue
    for (const group of summary.groups) {
      const prior = nativeUpgradeFloor(old, group.bonusType)
      if (prior === undefined) continue
      const amount = effectiveNativeBonus(group)
      if (amount > prior) yield { name: summary.normalizedName, type: group.bonusType, amount }
    }
  }
}

export function countNativeUpgrades(
  summaries: readonly GearPlannerEffectSummary[],
  bonusBaselines: ReturnType<typeof upgradeBonusBaselines>
) {
  return bonusBaselines.size ? Array.from(nativeUpgradeBonuses(summaries, bonusBaselines)).length : 0
}
