import type { GearPlannerEffect } from './gearPlanner.types'

export function signedModifier(modifier: GearPlannerEffect['modifier']) {
  const value = String(modifier ?? '')
  return /^\d/.test(value) ? '+' + value : value
}

export function compoundSummary(name: string, effects: readonly GearPlannerEffect[]) {
  const bonuses = effects.map((effect) => String(effect.bonus ?? '').trim())
  const values = effects.map((effect) => signedModifier(effect.modifier))
  const bonus = new Set(bonuses).size === 1 ? bonuses[0] : 'Mixed'
  const value = new Set(values).size === 1 ? values[0] : 'Varies'
  let label = name
  if (value && value !== 'Varies') {
    label = label.replace(/ (?:[+-]|- )\d+(?:\.\d+)?(?:%|\[W\])?$/, '')
    const prefix = bonus === 'Insight' ? 'Insightful' : bonus
    if (prefix && label.startsWith(prefix + ' ')) label = label.slice(prefix.length + 1)
    const suffix = ' ' + bonus + ' Bonus'
    if (bonus && label.endsWith(suffix)) label = label.slice(0, -suffix.length).replace(/ -$/, '')
  }
  return { bonus: bonus || 'Effects', label: label || name, value }
}
