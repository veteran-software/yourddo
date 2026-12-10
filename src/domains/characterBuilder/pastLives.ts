import type { Catalog } from './catalog'

export const heroicCompletionist = 1879106761
export const racialCompletionist = 1879238428
export const epicCompletionist = 1879201601
export const completionistIds = new Set([heroicCompletionist, racialCompletionist, epicCompletionist])
export const pastLifeTabs = ['Heroic', 'Racial', 'Iconic', 'Epic'] as const
type PastLifeTab = (typeof pastLifeTabs)[number]

export interface PastLifeRow {
  id: number
  name: string
  iconId?: number
  ids: number[]
  max: number
}

type PastLifeCatalog = Pick<Catalog, 'feats' | 'races' | 'classes'>

function pastLifeRows(data: PastLifeCatalog) {
  const rows: Record<PastLifeTab, PastLifeRow[]> = { Heroic: [], Racial: [], Iconic: [], Epic: [] }
  for (const feat of data.feats.values()) {
    if (completionistIds.has(feat.id) || feat.trainable || (feat.maxAcquisitions ?? 0) < 2) continue
    const tab = pastLifeTabs.find((name) => feat.file === 'feat/past-life/' + name.toLowerCase() + '-past-lives.json')
    if (tab && tab !== 'Racial') rows[tab].push({ ...feat, ids: [feat.id], max: feat.maxAcquisitions ?? 3 })
  }
  const seenRaces = new Map<number, PastLifeRow>()
  for (const race of data.races.values()) {
    const ranks = race.racialPastLifeFeats?.toSorted((a, b) => a.rank - b.rank)
    if (!ranks?.length) continue
    const shared = seenRaces.get(ranks[0].id)
    if (shared) {
      shared.name += ' / ' + race.name
      continue
    }
    const row = {
      id: race.id,
      name: race.name,
      iconId: race.maleIconId,
      ids: ranks.map((rank) => rank.id),
      max: ranks.length
    }
    seenRaces.set(ranks[0].id, row)
    rows.Racial.push(row)
  }
  return rows
}

export function pastLifeProgress(data: PastLifeCatalog, saved: number[]) {
  const counts = new Map<number, number>()
  for (const id of saved) counts.set(id, (counts.get(id) ?? 0) + 1)
  const rows = pastLifeRows(data)
  const count = (row: PastLifeRow) =>
    row.ids.length > 1
      ? row.ids.findLastIndex((id) => counts.has(id)) + 1
      : Math.min(counts.get(row.ids[0]) ?? 0, row.max)
  const heroicByName = new Map(rows.Heroic.map((row) => [row.name, row.id]))
  const standards = [...data.classes.values()].filter((cls) => cls.kind === 'standard')
  const families = new Set<number>()
  // The current export associates passive heroic feats with classes by the published display name.
  for (const cls of data.classes.values()) {
    const base = data.classes.get(cls.baseClassId ?? -1)
    if (cls.kind === 'archetype' && !base) continue
    const name = cls.kind === 'archetype' && base ? base.name + ' (' + cls.name + ')' : cls.name
    const id = heroicByName.get(name)
    if (id !== undefined && counts.has(id)) families.add(cls.baseClassId ?? cls.id)
  }
  const racial = rows.Racial.filter((row) => count(row) === row.max).length
  const total = (tab: PastLifeTab) => rows[tab].reduce((sum, row) => sum + count(row), 0)
  return {
    rows,
    selectableIds: new Set(Object.values(rows).flatMap(group => group.flatMap(row => row.ids))),
    count,
    epic: total('Epic'),
    racial,
    // Iconic True Reincarnation also awards a Heroic past life.
    qualifyingReincarnations: total('Racial') + Math.max(total('Heroic'), total('Iconic')),
    heroicFamilies: standards.filter((cls) => families.has(cls.id)).length,
    heroicTotal: standards.length,
    racialFeats: rows.Racial.flatMap((row) => row.ids.slice(0, count(row))),
    racialIds: new Set(rows.Racial.flatMap((row) => row.ids))
  }
}

export function setPastLifeCount(saved: number[], row: PastLifeRow, count: number) {
  const previous = saved.filter((id) => !row.ids.includes(id))
  const next = row.ids.length > 1 ? row.ids.slice(0, count) : new Array<number>(count).fill(row.ids[0])
  return [...previous, ...next]
}
