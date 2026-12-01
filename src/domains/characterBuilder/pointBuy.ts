import type { Class, Race } from './catalog'
import { abilities, type Build } from './model'

const drowRaceId = 1879071100
const costs = [0, 1, 2, 3, 4, 5, 6, 8, 10, 13, 16] as const

export function startingPointBuy(b: Build, race: Race | undefined, iconic: Class | undefined) {
  const inputs = b.creation
  let tier: 'First life' | 'Hero' | 'Legend' | null = null
  let budget: number | null = null
  let reason = ''
  if (inputs) {
    const lives = inputs.reincarnations
    const qualifying = lives['Heroic True'] + lives.Racial + lives['Iconic True']
    tier = qualifying === 0 ? 'First life' : qualifying === 1 ? 'Hero' : 'Legend'
  }
  if (!inputs) reason = 'Confirm the server unlock and reincarnation history for this saved character.'
  else if (!race || (b.iconicId !== null && iconic?.kind !== 'iconic'))
    reason = 'Choose a race or iconic origin to determine the budget.'
  else if (tier === 'Hero') budget = race.id === drowRaceId ? 30 : 34
  else if (tier === 'Legend') budget = race.id === drowRaceId ? 32 : 36
  else if (iconic?.kind === 'iconic' && inputs.iconicProfile === 'default') budget = 32
  else if (iconic?.kind === 'iconic' && !inputs.unlocked32)
    reason = 'The first-life custom iconic budget on a server with 32-point builds locked is unverified.'
  else budget = race.id === drowRaceId || !inputs.unlocked32 ? 28 : 32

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
  return { tier, budget, rows, spent, remaining, invalid, reason, complete: remaining === 0 }
}
export type PointBuy = ReturnType<typeof startingPointBuy>
