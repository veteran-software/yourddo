import type { GearPlannerItem } from './gearPlanner.types'

const nameKey = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase()

export function catalogIdentity(item: GearPlannerItem) {
  const { catalogId, suppressedPowerRecipeId, pageTitle, name } = item.source
  if (catalogId !== undefined) return 'item:' + String(catalogId)
  if (suppressedPowerRecipeId !== undefined) return 'suppressed-power:' + String(suppressedPowerRecipeId)
  return JSON.stringify([item.sourceFile, pageTitle ?? name, item.minimumLevel])
}

export function catalogVariants(items: readonly GearPlannerItem[]) {
  return Object.fromEntries(items.map((item) => {
    const { enchantments, catalogMythicRoll } = item.source
    const names = enchantments?.map((effect) => nameKey(effect.name)) ?? []
    if (catalogMythicRoll) names.push(nameKey(catalogMythicRoll.name))
    return [catalogIdentity(item), names]
  }))
}

export function matchingVariantIds(variants: Readonly<Record<string, string[]>>, reported: readonly string[] = []) {
  const rows = Object.entries(variants)
  const evidence = reported.map(nameKey).filter(effect => rows.some(([, names]) => names.includes(effect)))
  const matches = rows.filter(([, names]) => evidence.every(effect => names.includes(effect)))
  return (matches.length ? matches : rows).map(([id]) => id)
}
