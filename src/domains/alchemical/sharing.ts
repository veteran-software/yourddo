import {
  alchemicalStages,
  resolveAlchemicalPlan,
  type AlchemicalBase,
  type AlchemicalData,
  type AlchemicalSelection
} from './data'

export interface Selection {
  family: AlchemicalBase['family']
  baseId: number | null
  recipes: AlchemicalSelection
}

export function alchemicalPlanPath(baseId: number, ids: readonly number[], search = '') {
  const build = btoa([baseId, ...ids].join(',')).replace(/=+$/, '')
  const params = new URLSearchParams(search)
  params.delete('base')
  params.delete('recipes')
  params.set('build', '1.' + build)
  return '/alchemical?' + params.toString()
}

function restore(data: AlchemicalData, base: AlchemicalBase, ids: number[]) {
  const recipes: AlchemicalSelection = {}
  for (const [index, stage] of alchemicalStages.entries()) {
    if (index >= ids.length) break
    recipes[stage] = ids[index]
  }
  const { selected } = resolveAlchemicalPlan(data, base, recipes)
  const restored = Object.fromEntries(selected.map((r) => [r.stage, r.id]))
  const missing = ids.flatMap((id, index) => {
    const stage = alchemicalStages[index]
    if (restored[stage] === id) return []
    const name = data.recipes.find((recipe) => recipe.id === id)?.name
    const label = index === 0 ? 'Material binding' : 'Tier ' + String(index)
    return [name ? label + ' (' + name + ')' : label]
  })
  return {
    selection: { family: base.family, baseId: base.id, recipes: restored },
    warning: missing.length ? 'Unavailable or incompatible binding selections: ' + missing.join(', ') + '. Choose a replacement.' : undefined
  }
}

export function linkedSelection(
  data: AlchemicalData,
  search: string
): { selection?: Selection; warning?: string } | null {
  const params = new URLSearchParams(search)
  if (!['base', 'recipes', 'build'].some((key) => params.has(key))) return null
  const invalid = { warning: 'This shared build link could not be read.' }
  let baseId = params.get('base')
  const legacyIds = params.get('recipes')
  let ids = legacyIds ? legacyIds.split(',').map(Number) : []
  const build = params.get('build')
  if (build !== null) {
    const token = /^1\.([A-Za-z0-9]+)$/.exec(build)?.[1]
    if (!token) return invalid
    try {
      const decoded = atob(token)
      if (!/^\d+(,\d+)*$/.test(decoded)) return invalid
      const [base, ...recipes] = decoded.split(',')
      baseId = base
      ids = recipes.map(Number)
    } catch {
      return invalid
    }
  }
  if (ids.length > alchemicalStages.length || !ids.every(Number.isSafeInteger)) return invalid
  const base = data.bases.find((entry) => String(entry.id) === baseId)
  return base ? restore(data, base, ids) : { warning: 'The shared base item is unavailable in the current catalog.' }
}

export function exportAlchemicalPlan(baseId: number, recipes: readonly number[]) {
  return JSON.stringify({ system: 'alchemical', version: 1, baseId, recipes }, null, 2)
}

export function importAlchemicalPlan(text: string, data: AlchemicalData): Selection {
  const build: unknown = JSON.parse(text)
  if (
    !build ||
    typeof build !== 'object' ||
    !('system' in build) ||
    build.system !== 'alchemical' ||
    !('version' in build) ||
    build.version !== 1 ||
    !('baseId' in build) ||
    !('recipes' in build) ||
    !Array.isArray(build.recipes) ||
    build.recipes.length > alchemicalStages.length ||
    !build.recipes.every((id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id))
  ) {
    throw new Error('Choose a version 1 Alchemical crafting build.')
  }
  const base = data.bases.find((entry) => entry.id === build.baseId)
  if (!base) throw new Error('This base item is unavailable in the current catalog.')
  const { selection, warning } = restore(data, base, build.recipes)
  if (warning) throw new Error(warning)
  return selection
}
