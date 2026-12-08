const seasonByEffect = new Map([
  [1879310033, 'The Court of Strahd'],
  [1879300993, 'Symphony of the Fey']
])

export const hardcoreSeasons = [...seasonByEffect.values()]

export function hardcoreSeasonForEffect(id?: number, name?: unknown) {
  const seasonName = id === undefined ? undefined : seasonByEffect.get(id)
  if (seasonName) return seasonName
  if (typeof name !== 'string') return undefined
  const normalized = name.trim().toLowerCase()
  return hardcoreSeasons.find(season => season.toLowerCase() === normalized)
}

export function reportedHardcoreSeasons(names: readonly string[] = []) {
  return [...new Set(names.flatMap(name => hardcoreSeasonForEffect(undefined, name) ?? []))]
}

const anySeason = 'Any hardcore season'
export const hardcoreSeasonFilters = [anySeason, ...hardcoreSeasons]

export function matchesHardcoreSeason(seasons: readonly string[] | undefined, filter: string | null) {
  if (!filter) return true
  return filter === anySeason ? Boolean(seasons?.length) : seasons?.includes(filter) === true
}
