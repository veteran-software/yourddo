import { catalogIdentity } from './troveVariants'
import { enabledOwners, ownerSlots } from './character'
import type { GearPlannerSetup } from './setups'
import {
  inventoryForServer,
  legacyTroveCharacter,
  troveLevelMatch,
  TroveSnapshot,
  type TroveHolding,
  type TroveInventory
} from './trove'

import type { GearPlannerItem, GearPlannerSlot } from './gearPlanner.types'

interface Need {
  item?: GearPlannerItem
  name: string
  uses: string[]
  filigree: boolean
}
export type FarmStatus = 'Farm' | 'Collect' | 'Owned' | 'Check'
export interface FarmTask {
  variantKey?: string
  minimumLevel?: number
  name: string
  uses: string[]
  status: FarmStatus
  group: string
  quantity: number
  notes: string[]
}

export function farmTaskKey(task: FarmTask, character: string) {
  const parts: unknown[] = [
    character.trim().toLowerCase(),
    task.name,
    task.status,
    task.group,
    task.quantity,
    task.uses
  ]
  if (task.minimumLevel !== undefined) parts.push(task.minimumLevel)
  if (task.variantKey) parts.push(task.variantKey)
  return JSON.stringify(parts)
}

interface EquippedHost {
  slot: GearPlannerSlot
  item: GearPlannerItem
  planned: string[]
}

interface HostMatch {
  slot: GearPlannerSlot
  holding: TroveHolding
  status: 'Owned' | 'Collect'
  matched: string[]
}

function matchingGems(installed: readonly string[], planned: readonly string[]) {
  const available = installed.map((name) => name.toLowerCase())
  return planned.filter((name) => {
    const index = available.indexOf(name.toLowerCase())
    if (index < 0) return false
    available.splice(index, 1)
    return true
  })
}

interface Assignment {
  mask: number
  score: number
  remaining: number[]
  matches: HostMatch[]
}

function keepBest(states: Map<string, Assignment>, entry: Assignment) {
  const key = [entry.mask, ...entry.remaining].join(',')
  if (entry.score > (states.get(key)?.score ?? -1)) states.set(key, entry)
}

function gemDemand(hosts: EquippedHost[], inventory: TroveSnapshot, target: string) {
  const planned = hosts.flatMap((host) => host.planned.map((name) => name.toLowerCase()))
  const demand = new Map<string, number>()
  for (const gem of planned) demand.set(gem, (demand.get(gem) ?? 0) + 1)
  const covered = new Set<string>()
  const partial = new Map<string, number>()
  const shortages: number[] = []
  for (const [name, needed] of demand) {
    const loose = (inventory.holdings.get(name) ?? []).reduce((sum, holding) => {
      const status = troveHoldingAvailability(holding, target)
      return status === 'Owned' || status === 'Collect' ? sum + holding.quantity : sum
    }, 0)
    if (loose >= needed) covered.add(name)
    else if (loose > 0) {
      partial.set(name, shortages.length)
      shortages.push(needed - loose)
    }
  }

  // Avoid farming first, then prefer more installed gems, then gear already on the character.
  const gemWeight = hosts.length + 1
  const shortfallWeight = (planned.length + 1) * gemWeight
  return { counts: demand, covered, partial, shortages, gemWeight, shortfallWeight }
}

function installedHostChoices(group: EquippedHost[], holding: TroveHolding, target: string) {
  const status = troveHoldingAvailability(holding, target)
  const gems = holding.installedAugments
  if (!gems?.length || (status !== 'Owned' && status !== 'Collect')) return []
  return group.flatMap(({ slot, item, planned }, index) => {
    if (troveLevelMatch(holding, item) !== 'match') return []
    const matched = matchingGems(gems, planned)
    const match: HostMatch = { slot, holding, matched, status }
    return matched.length ? [{ bit: 1 << index, match }] : []
  })
}

function assignHolding(
  states: Map<string, Assignment>,
  choices: ReturnType<typeof installedHostChoices>,
  quantity: number,
  demand: ReturnType<typeof gemDemand>
) {
  function assign(prior: Assignment, bit: number, match: HostMatch) {
    const remaining = [...prior.remaining]
    let score = prior.score + match.matched.length * demand.gemWeight + Number(match.status === 'Owned')
    for (const gem of match.matched) {
      const key = gem.toLowerCase()
      const index = demand.partial.get(key)
      if (demand.covered.has(key) || (index !== undefined && !remaining[index])) continue
      if (index !== undefined) remaining[index]--
      score += demand.shortfallWeight
    }
    keepBest(states, { mask: prior.mask | bit, score, remaining, matches: [...prior.matches, match] })
  }
  for (let copy = 0; copy < Math.min(quantity, choices.length); copy++) {
    // Expand the previous generation only, so each physical copy is used at most once.
    const previous = states
    states = new Map(previous)
    for (const prior of previous.values()) {
      for (const { bit, match } of choices) {
        if (!(prior.mask & bit)) assign(prior, bit, match)
      }
    }
  }
  return states
}

function finishHostGroup(group: EquippedHost[], states: Map<string, Assignment>, demand: ReturnType<typeof gemDemand>) {
  // Slots of this item cannot compete for a different item. Only shared gem shortages carry forward.
  for (const host of group) {
    for (const gemName of host.planned) {
      const key = gemName.toLowerCase()
      demand.counts.set(key, (demand.counts.get(key) ?? 0) - 1)
    }
  }
  const next = new Map<string, Assignment>()
  for (const candidate of states.values()) {
    for (const [gem, index] of demand.partial) if (!demand.counts.get(gem)) candidate.remaining[index] = 0
    keepBest(next, { ...candidate, mask: 0 })
  }
  return next
}

function assignInstalledHosts(hosts: EquippedHost[], inventory: TroveSnapshot, target: string) {
  const groups = Map.groupBy(
    hosts.filter((host) => host.planned.length),
    (host) => host.item.source.name.trim().toLowerCase()
  )
  const demand = gemDemand(hosts, inventory, target)
  let states = new Map<string, Assignment>()
  const unassigned: Assignment = { mask: 0, score: 0, remaining: demand.shortages, matches: [] }
  keepBest(states, unassigned)
  for (const [name, group] of groups) {
    for (const holding of inventory.holdings.get(name) ?? []) {
      states = assignHolding(states, installedHostChoices(group, holding, target), holding.quantity, demand)
    }
    states = finishHostGroup(group, states, demand)
  }
  return [...states.values()].reduce((best, entry) => (entry.score > best.score ? entry : best), unassigned).matches
}

function equippedHosts(setup: GearPlannerSetup) {
  return enabledOwners(setup.character.classes).flatMap((owner) =>
    ownerSlots[owner].flatMap((slot) => {
      const item = setup.equipment[slot]
      const planned = item ? Object.values(setup.slottedAugments[item.id] ?? {}).map((augment) => augment.name) : []
      return item ? [{ slot, item, planned }] : []
    })
  )
}

function installedGemTask(
  host: HostMatch | undefined,
  name: string,
  item: GearPlannerItem,
  use: string
): FarmTask | undefined {
  const index = host?.matched.indexOf(name) ?? -1
  if (!host || index < 0) return
  host.matched.splice(index, 1)
  return {
    name,
    group: host.holding.location,
    quantity: 1,
    uses: [use],
    status: host.status,
    notes: ['Installed in ' + item.source.name]
  }
}

function taskVariant(item?: GearPlannerItem) {
  return {
    variantKey: item?.sameLevelVariants && catalogIdentity(item),
    minimumLevel: item?.hasLevelVariants ? item.minimumLevel : undefined
  }
}

function equippedNeeds(setup: GearPlannerSetup, inventory: TroveInventory, target: string) {
  const hosts = equippedHosts(setup)
  const matches = new Map<GearPlannerSlot, HostMatch>()
  const used = new Map<TroveHolding, number>()
  const assignments = inventory instanceof TroveSnapshot ? assignInstalledHosts(hosts, inventory, target) : []
  for (const match of assignments) {
    matches.set(match.slot, match)
    used.set(match.holding, (used.get(match.holding) ?? 0) + 1)
  }
  const installed: FarmTask[] = []
  const needs = new Map<string, Need>()
  function add(name: string, use: string, filigree = false, item?: GearPlannerItem) {
    const key = JSON.stringify([
      name.trim().toLowerCase(),
      item?.minimumLevel,
      item?.sameLevelVariants && catalogIdentity(item)
    ])
    const existing = needs.get(key)
    if (existing) {
      existing.uses.push(use)
      return
    }
    needs.set(key, { name, uses: [use], filigree, item })
  }
  for (const { slot, item, planned } of hosts) {
    const host = matches.get(slot)
    if (host)
      installed.push({
        name: item.source.name,
        ...taskVariant(item),
        status: host.status,
        group: host.holding.location,
        quantity: 1,
        uses: [slot],
        notes: []
      })
    else add(item.source.name, slot, false, item)
    const use = slot + ' · Augment'
    for (const name of planned) {
      const task = installedGemTask(host, name, item, use)
      if (task) installed.push(task)
      else add(name, use)
    }
    for (const fil of Object.values(setup.slottedFiligrees[item.id] ?? {})) add(fil.name, slot + ' · Filigree', true)
  }
  return { needs, installed, used }
}

function pooledVariantTasks(missing: FarmTask[], allocate: (uses: string[]) => FarmTask[]) {
  if (!missing.length) return []
  const versions = missing.flatMap((task) =>
    task.uses.map((slot) => (task.minimumLevel === undefined ? slot : slot + ' (ML ' + String(task.minimumLevel) + ')'))
  )
  const pooled = allocate(versions)
  const single = missing.length === 1 ? missing[0] : undefined
  const variants = missing.map((task) => task.variantKey)
  const variantKey = variants.some(Boolean) ? JSON.stringify(variants) : undefined
  for (const task of pooled) {
    task.variantKey = single ? single.variantKey : variantKey
    task.minimumLevel = single?.minimumLevel
    task.uses = single?.uses ?? versions
    if (task.status === 'Farm') task.notes.push(...new Set(missing.flatMap((entry) => entry.notes)))
  }
  return pooled
}

function farmingTasksForGroup(
  name: string,
  group: Need[],
  inventory: TroveInventory,
  target: string,
  used: Map<TroveHolding, number>
) {
  const holdings = inventory instanceof TroveSnapshot ? inventory.holdings.get(name) : undefined
  const unknown = holdings?.filter((h) => group.every((need) => troveLevelMatch(h, need.item) === 'unknown'))
  const allocate = (need: Need, stock: TroveHolding[] | undefined) =>
    farmingTasks(name, need, inventory, target, used, stock)
  if (group.length < 2 || !unknown?.some((h) => troveHoldingAvailability(h, target) !== 'bound'))
    return group.flatMap((need) => allocate(need, holdings))
  // Match known versions first, then share the unverified stock among all remaining needs.
  const known = holdings?.filter((h) => !unknown.includes(h))
  const exact = group.flatMap((need) => allocate(need, known))
  const missing = exact.filter((task) => task.status === 'Farm')
  return [
    ...exact.filter((task) => task.status !== 'Farm'),
    ...pooledVariantTasks(missing, (uses) => allocate({ ...group[0], uses }, unknown))
  ]
}

export function farmingList(
  setup: GearPlannerSetup,
  inventory: TroveInventory,
  character: string,
  names?: ReadonlySet<string>
) {
  inventory = inventoryForServer(inventory, setup.troveServer)
  const tasks: FarmTask[] = []
  const target = character.trim().toLowerCase()
  const { needs, installed, used } = equippedNeeds(setup, inventory, target)
  const byName = Map.groupBy(needs.values(), (need) => need.name.trim().toLowerCase())
  for (const [name, group] of byName) {
    if (!names || names.has(name)) tasks.push(...farmingTasksForGroup(name, group, inventory, target, used))
  }
  for (const task of installed) {
    if (names && !names.has(task.name.toLowerCase())) continue
    const existing = tasks.find(
      (t) =>
        t.name === task.name &&
        t.minimumLevel === task.minimumLevel &&
        t.variantKey === task.variantKey &&
        t.group === task.group &&
        t.status === task.status
    )
    if (existing) {
      existing.quantity += task.quantity
      existing.uses.push(...task.uses)
      existing.notes = [...new Set([...existing.notes, ...task.notes])]
    } else tasks.push(task)
  }
  return tasks
}

function matchingStock(copies: readonly TroveHolding[], need: Need, target: string) {
  return copies.flatMap((h) => {
    const level = troveLevelMatch(h, need.item)
    if (level === 'different') return []
    const status = troveHoldingAvailability(h, target)
    return [{ h, level, status: level === 'unknown' && status !== 'bound' ? 'Check' : status } as const]
  })
}

function verificationNotes(need: Need, level: ReturnType<typeof troveLevelMatch>, status: FarmStatus) {
  if (level === 'unknown')
    return [need.item?.sameLevelVariants ? 'Verify the item version in Trove.' : 'Verify the minimum level in Trove.']
  return status === 'Check' ? ['Verify owner or binding in Trove.'] : []
}

function farmingTasks(
  key: string,
  need: Need,
  inventory: TroveInventory,
  target: string,
  used: Map<TroveHolding, number>,
  holdings: TroveHolding[] | undefined
) {
  const tasks: FarmTask[] = []
  let remaining = need.uses.length
  function task(status: FarmStatus, group: string, quantity: number, notes: string[] = []) {
    const offset = need.uses.length - remaining
    const uses = need.uses.slice(offset, offset + quantity)
    const previous = tasks.find((t) => t.name === need.name && t.status === status && t.group === group)
    if (previous) {
      previous.quantity += quantity
      previous.uses.push(...uses)
    } else
      tasks.push({
        name: need.name,
        ...taskVariant(need.item),
        uses,
        status,
        group,
        quantity,
        notes
      })
    remaining -= quantity
  }
  const owners = inventory.get(key)
  // Earlier imports prove at least one copy at each named location.
  const stock =
    holdings ??
    owners?.map((location) => ({
      location,
      character: legacyTroveCharacter(location),
      quantity: 1,
      binding: 'unknown' as const
    }))
  const blocked: string[] = []
  function allocateStock(copies: readonly TroveHolding[]) {
    const available = matchingStock(copies, need, target)
    for (const status of ['Owned', 'Collect', 'Check', 'bound'] as const) {
      for (const { h, status: kind, level } of available) {
        const quantity = h.quantity - (used.get(h) ?? 0)
        if (!remaining || kind !== status || quantity <= 0) continue
        if (status === 'bound') {
          blocked.push(h.location + ' · Character-bound')
          continue
        }
        const allocated = Math.min(remaining, quantity)
        used.set(h, (used.get(h) ?? 0) + allocated)
        task(status, h.location || 'Location unavailable', allocated, verificationNotes(need, level, status))
      }
    }
  }
  if (stock?.length) allocateStock(stock)
  if (remaining && owners !== undefined && !holdings) {
    task('Check', 'Earlier Trove import', remaining, [...owners, 'Reimport Trove to verify quantities and binding.'])
  } else if (remaining && need.filigree && key.endsWith(' (rare)') && inventory.has(key.replace(/ \(rare\)$/, ''))) {
    task('Check', 'Verify rare filigree', remaining, [
      'Trove lists the base name only. Check the rarity before farming.'
    ])
  }
  if (remaining) task('Farm', '', remaining, blocked)
  return tasks
}

export function troveHoldingAvailability(h: TroveHolding, target: string) {
  const shared = /^Shared (?:Crafting )?Bank(?: ·|$)/.test(h.location)
  if (!target) return 'Owned'
  if (h.character?.toLowerCase() === target) return 'Owned'
  if (h.binding === 'character' && h.character) return 'bound'
  if (shared || (h.character && h.binding === 'transferable')) return 'Collect'
  return 'Check'
}
