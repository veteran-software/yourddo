import { encodeCraftingChoices, decodeCraftingChoices } from '../../shared/serialization/craftingLink'
import { resolveThunderPlan, thunderDomain, thunderSelection, type ThunderData } from './data'

export function thunderPlanPath(baseId: number, recipes: readonly number[], search = '') {
  const params = new URLSearchParams(search)
  params.delete('base')
  params.delete('recipes')
  params.set('build', encodeCraftingChoices(baseId, recipes))
  return '/' + thunderDomain + '?' + params.toString()
}

function restore(data: ThunderData, baseId: unknown, recipes: unknown) {
  if (
    typeof baseId !== 'number' ||
    !Array.isArray(recipes) ||
    recipes.length > 3 ||
    !recipes.every((id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id))
  )
    throw new Error('Invalid Thunder-Forged build.')
  const base = data.bases.get(baseId)
  if (!base) throw new Error('The Thunder-Forged base item is unavailable.')
  const plan = resolveThunderPlan(
    base,
    Object.fromEntries(base.recipes.filter(({ id }) => recipes.includes(id)).map(({ stage, id }) => [stage, id]))
  )
  if (plan.selected.length !== recipes.length || plan.selected.some(({ id }, index) => id !== recipes[index]))
    throw new Error('This build contains an unavailable or out-of-order recipe.')
  return { baseId, recipes: thunderSelection(plan.selected) }
}

export function linkedThunderPlan(data: ThunderData, search: string) {
  const params = new URLSearchParams(search)
  const token = params.get('build')
  if (token !== null) {
    const decoded = decodeCraftingChoices(token)
    if (!decoded) throw new Error('This Thunder-Forged link could not be read.')
    return restore(data, decoded.base, decoded.recipes)
  }
  if (!params.has('base')) return null
  const recipes = params.get('recipes')
  return restore(data, Number(params.get('base')), recipes ? recipes.split(',').map(Number) : [])
}

export function exportThunderPlan(baseId: number, recipes: readonly number[]) {
  return JSON.stringify({ system: thunderDomain, version: 1, baseId, recipes }, null, 2)
}

export function importThunderPlan(text: string, data: ThunderData) {
  const build: unknown = JSON.parse(text)
  if (
    !build ||
    typeof build !== 'object' ||
    !('system' in build) ||
    build.system !== thunderDomain ||
    !('version' in build) ||
    build.version !== 1 ||
    !('baseId' in build) ||
    !('recipes' in build)
  )
    throw new Error('Choose a version 1 Thunder-Forged build.')
  return restore(data, build.baseId, build.recipes)
}
