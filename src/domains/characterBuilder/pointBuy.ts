import type { Class, Race } from './catalog'
import { abilities, type Build } from './model'

const drowRaceId = 1879071100
const costs = [0, 1, 2, 3, 4, 5, 6, 8, 10, 13, 16] as const

function lifeTier(inputs: Build['creation']) {
  if (!inputs) return null
  const { reincarnations } = inputs
  const lives = reincarnations['Heroic True'] + reincarnations.Racial + reincarnations['Iconic True']

  if (lives === 0) return 'First life'
  return lives === 1 ? 'Hero' : 'Legend'
}

function pointBudget(b: Build, race: Race | undefined, iconic: Class | undefined) {
  const inputs = b.creation
  const tier = lifeTier(inputs)
  let budget: number | null = null
  let reason = ''
  if (!inputs) reason = 'Confirm the server unlock and reincarnation history for this saved character.'
  else if (!race || (b.iconicId !== null && iconic?.kind !== 'iconic'))
    reason = 'Choose a race or iconic origin to determine the budget.'
  else if (tier === 'Hero' || tier === 'Legend')
    budget = (race.id === drowRaceId ? 30 : 34) + (tier === 'Legend' ? 2 : 0)
  else if (iconic?.kind === 'iconic' && inputs.iconicProfile === 'default') budget = 32
  else if (iconic?.kind === 'iconic' && !inputs.unlocked32)
    reason = 'The first-life custom iconic budget on a server with 32-point builds locked is unverified.'
  else budget = race.id === drowRaceId || !inputs.unlocked32 ? 28 : 32

  return { tier, budget, reason }
}

export function startingPointBuy(b: Build, race: Race | undefined, iconic: Class | undefined) {
  const { tier, budget, reason } = pointBudget(b, race, iconic)
  const rows = abilities.map((ability) => {
    const purchased = b.abilities[ability]
    const modifier = race?.abilityModifiers?.[ability] ?? 0
    const costIndex = purchased - 8
    const cost = costs[costIndex] ?? null
    const nextCost = costs[costIndex + 1]
    const increaseCost = cost !== null && nextCost !== undefined ? nextCost - cost : null
    return { ability, purchased, modifier, score: purchased + modifier, cost, increaseCost }
  })
  const invalid = rows.filter((r) => r.cost === null)
  const spent = invalid.length ? null : rows.reduce((sum, r) => sum + (r.cost ?? 0), 0)
  const remaining = budget !== null && spent !== null ? budget - spent : null
  let error = ''
  if (invalid.length) error = 'Starting purchases must be between 8 and 18'
  else if (remaining !== null && remaining < 0) error = 'Remove ' + String(-remaining) + ' starting ability points'
  return { tier, budget, rows, spent, remaining, invalid, reason, error, complete: remaining === 0 }
}
export type PointBuy = ReturnType<typeof startingPointBuy>
