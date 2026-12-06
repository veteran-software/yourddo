import { enabledOwners, ownerSlots } from './character'
import type { GearPlannerSetup } from './setups'
import { legacyTroveCharacter, troveLevelMatch, TroveSnapshot, type TroveHolding, type TroveInventory } from './trove'

import type { GearPlannerItem, GearPlannerSlot } from './gearPlanner.types'

interface Need {
  item?: GearPlannerItem
  name: string
  uses: string[]
  filigree: boolean
}
export type FarmStatus = 'Farm' | 'Collect' | 'Owned' | 'Check'
export interface FarmTask {
  minimumLevel?: number
  name: string
  uses: string[]
  status: FarmStatus
  group: string
  quantity: number
  notes: string[]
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

// For each subset of same-name slots, keep the assignment that covers the most gems.
function assignInstalledHosts(hosts: EquippedHost[], holdings: TroveHolding[], target: string) {
  const assignments = new Map<number, { score: number; matches: HostMatch[] }>([[0, { score: 0, matches: [] }]])
  for (const holding of holdings) {
    const status = troveHoldingAvailability(holding, target)
    if (!holding.installedAugments?.length || (status !== 'Owned' && status !== 'Collect')) continue
    const choices = hosts.flatMap(({ slot, item, planned }, index) => {
      if (troveLevelMatch(holding, item) !== 'match') return []
      const matched = matchingGems(holding.installedAugments ?? [], planned)
      const match: HostMatch = { slot, holding, matched, status }
      // One extra matched gem takes priority over all ownership tie-breaks.
      const score = matched.length * (hosts.length + 1) + Number(status === 'Owned')
      return matched.length ? [{ bit: 1 << index, match, score }] : []
    })
    for (let copy = 0; copy < Math.min(holding.quantity, choices.length); copy++) {
      for (const [mask, prior] of [...assignments]) {
        for (const choice of choices) {
          if (mask & choice.bit) continue
          const next = mask | choice.bit
          const score = prior.score + choice.score
          if (score > (assignments.get(next)?.score ?? 0))
            assignments.set(next, { score, matches: [...prior.matches, choice.match] })
        }
      }
    }
  }
  return [...assignments.values()].reduce((best, entry) => (entry.score > best.score ? entry : best)).matches
}

function equippedNeeds(setup: GearPlannerSetup, inventory: TroveInventory, target: string) {
  const hosts = enabledOwners(setup.character.classes).flatMap((owner) =>
    ownerSlots[owner].flatMap((slot) => {
      const item = setup.equipment[slot]
      const planned = item ? Object.values(setup.slottedAugments[item.id] ?? {}).map((augment) => augment.name) : []
      return item ? [{ slot, item, planned }] : []
    })
  )
  const matches = new Map<GearPlannerSlot, HostMatch>()
  const used = new Map<TroveHolding, number>()
  if (inventory instanceof TroveSnapshot) {
    const groups = Map.groupBy(
      hosts.filter((host) => host.planned.length),
      (host) => host.item.source.name.trim().toLowerCase()
    )
    for (const [name, group] of groups) {
      for (const match of assignInstalledHosts(group, inventory.holdings.get(name) ?? [], target)) {
        matches.set(match.slot, match)
        used.set(match.holding, (used.get(match.holding) ?? 0) + 1)
      }
    }
  }
  const installed: FarmTask[] = []
  const needs = new Map<string, Need>()
  function add(name: string, use: string, filigree = false, item?: GearPlannerItem) {
    const key = JSON.stringify([name.trim().toLowerCase(), item?.minimumLevel])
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
        minimumLevel: item.hasLevelVariants ? item.minimumLevel : undefined,
        status: host.status,
        group: host.holding.location,
        quantity: 1,
        uses: [slot],
        notes: []
      })
    else add(item.source.name, slot, false, item)
    const use = slot + ' · Augment'
    for (const name of planned) {
      const index = host?.matched.indexOf(name) ?? -1
      if (!host || index < 0) add(name, use)
      else {
        host.matched.splice(index, 1)
        const group = host.holding.location
        installed.push({
          name,
          group,
          quantity: 1,
          uses: [use],
          status: host.status,
          notes: ['Installed in ' + item.source.name]
        })
      }
    }
    for (const fil of Object.values(setup.slottedFiligrees[item.id] ?? {})) add(fil.name, slot + ' · Filigree', true)
  }
  return { needs, installed, used }
}

export function farmingList(
  setup: GearPlannerSetup,
  inventory: TroveInventory,
  character: string,
  names?: ReadonlySet<string>
) {
  const tasks: FarmTask[] = []
  const target = character.trim().toLowerCase()
  const { needs, installed, used } = equippedNeeds(setup, inventory, target)
  const byName = Map.groupBy(needs.values(), (need) => need.name.trim().toLowerCase())
  for (const [name, group] of byName) {
    if (names && !names.has(name)) continue
    const holdings = inventory instanceof TroveSnapshot ? inventory.holdings.get(name) : undefined
    const unknown = holdings?.filter((h) => h.minimumLevel === undefined)
    if (
      group.length < 2 ||
      !group.every((need) => need.item?.hasLevelVariants) ||
      !unknown?.some((h) => troveHoldingAvailability(h, target) !== 'bound')
    ) {
      for (const need of group) tasks.push(...farmingTasks(name, need, inventory, target, used, holdings))
      continue
    }
    // Match known versions first, then share the unverified stock among all remaining needs.
    const known = holdings?.filter((h) => h.minimumLevel !== undefined)
    const exact = group.flatMap((need) => farmingTasks(name, need, inventory, target, used, known))
    tasks.push(...exact.filter((task) => task.status !== 'Farm'))
    const missing = exact.filter((task) => task.status === 'Farm')
    if (!missing.length) continue
    const versions = missing.flatMap((task) =>
      task.uses.map((slot) => slot + ' (ML ' + String(task.minimumLevel) + ')')
    )
    const pooled = farmingTasks(name, { ...group[0], uses: versions }, inventory, target, used, unknown)
    for (const task of pooled) {
      task.minimumLevel = missing.length === 1 ? missing[0].minimumLevel : undefined
      task.uses = missing.length === 1 ? missing[0].uses : versions
      if (task.status === 'Farm') task.notes.push(...new Set(missing.flatMap((entry) => entry.notes)))
    }
    tasks.push(...pooled)
  }
  for (const task of installed) {
    if (names && !names.has(task.name.toLowerCase())) continue
    const existing = tasks.find(
      (t) =>
        t.name === task.name &&
        t.minimumLevel === task.minimumLevel &&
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

function farmingTasks(
  key: string,
  need: Need,
  inventory: TroveInventory,
  target: string,
  used: ReadonlyMap<TroveHolding, number>,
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
        minimumLevel: need.item?.hasLevelVariants ? need.item.minimumLevel : undefined,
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
    const available = copies.flatMap((h) => {
      const level = troveLevelMatch(h, need.item)
      if (level === 'different') return []
      const status = troveHoldingAvailability(h, target)
      return [{ h, level, status: level === 'unknown' && status !== 'bound' ? 'Check' : status }]
    })
    for (const status of ['Owned', 'Collect', 'Check', 'bound'] as const) {
      for (const { h, status: kind, level } of available) {
        const quantity = h.quantity - (used.get(h) ?? 0)
        if (!remaining || kind !== status || quantity <= 0) continue
        if (status === 'bound') {
          blocked.push(h.location + ' · Character-bound')
          continue
        }
        task(
          status,
          h.location || 'Location unavailable',
          Math.min(remaining, quantity),
          level === 'unknown'
            ? ['Verify the minimum level in Trove.']
            : status === 'Check'
              ? ['Verify owner or binding in Trove.']
              : []
        )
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
