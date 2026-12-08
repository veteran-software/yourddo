import { matchesHardcoreSeason, reportedHardcoreSeasons } from './hardcoreSeasons'
import { catalogIdentity, matchingVariantIds } from './troveVariants'
import type { GearPlannerItem } from './gearPlanner.types'

export const troveStorageKey = 'yourddo:gear-planner:trove-items'
const itemKey = (name: string) => name.trim().toLowerCase()

export type TroveInventory = ReadonlyMap<string, readonly string[]>

export interface TroveHolding {
  gameItemId?: number
  minimumLevel?: number
  installedAugments?: string[]
  effectNames?: string[]
  location: string
  character: string
  quantity: number
  binding: 'character' | 'transferable' | 'unknown'
}

export function troveMinimumLevel(level: unknown) {
  const numeric = typeof level === 'number' || typeof level === 'string' ? Number(level) : 0
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : undefined
}

function bindingRestriction(binding: unknown): TroveHolding['binding'] {
  if (binding === 'BtC' || binding === 'BoundToCharacter') return 'character'
  return ['BtA', 'BoundToAccount', 'None', 'Unbound'].includes(String(binding)) ? 'transferable' : 'unknown'
}

export class TroveSnapshot extends Map<string, string[]> {
  server?: string
  importedAt?: string
  isV5 = false
  readonly displayNames = new Map<string, string>()
  readonly holdings = new Map<string, TroveHolding[]>()

  record(
    name: string,
    location: string,
    character: unknown,
    quantity: number,
    binding: unknown,
    minimumLevel?: number,
    { gameItemId, installedAugments, effectNames }: Pick<TroveHolding, 'gameItemId' | 'installedAugments' | 'effectNames'> = {}
  ) {
    const key = itemKey(name)
    addTroveOwner(this, key, location)
    if (key && !this.displayNames.has(key)) this.displayNames.set(key, name.trim())
    const entries = this.holdings.get(key) ?? []
    const shared = location.startsWith('Shared Bank') || location.startsWith('Shared Crafting Bank')
    const owner = !shared && typeof character === 'string' && !/^[-—–]$/.test(character.trim()) ? character.trim() : ''
    const restriction = bindingRestriction(binding)
    const match = entries.find(
      (h) =>
        h.gameItemId === gameItemId &&
        h.location === location &&
        h.character === owner &&
        h.binding === restriction &&
        h.minimumLevel === minimumLevel &&
        JSON.stringify(h.effectNames) === JSON.stringify(effectNames) &&
        JSON.stringify(h.installedAugments) === JSON.stringify(installedAugments)
    )
    if (match) match.quantity += quantity
    else entries.push({
      gameItemId, location, character: owner, quantity, binding: restriction, minimumLevel, installedAugments, effectNames
    })
    this.holdings.set(key, entries)
  }
}

export function supportsSeasonSearch(inventory: TroveInventory) {
  return inventory instanceof TroveSnapshot && inventory.isV5
}

const noServerInventory: TroveInventory = new Map()

export function inventoryForServer(inventory: TroveInventory, server?: string) {
  return server && inventory instanceof TroveSnapshot && inventory.server && itemKey(server) !== itemKey(inventory.server)
    ? noServerInventory
    : inventory
}

export function legacyTroveCharacter(location: string) {
  if (!location.endsWith(')')) return ''
  const [prefix] = location.slice(0, -1).split(' · ', 1)
  const split = prefix.lastIndexOf(' (')
  return split > 0 ? prefix.slice(0, split) : ''
}

export function troveCharacterNames(inventory: TroveInventory) {
  const characters = new Set<string>()
  for (const [key, owners] of inventory) {
    const holdings = inventory instanceof TroveSnapshot ? inventory.holdings.get(key) : undefined
    const names = holdings?.length ? holdings.map((h) => h.character) : owners.map(legacyTroveCharacter)
    for (const name of names) if (name) characters.add(name)
  }
  return [...characters].sort((a, b) => a.localeCompare(b))
}

export function serializeTroveInventory(inventory: TroveInventory, importedAt: string) {
  const items = [...inventory].map(([name, owners]) => [
    name,
    owners,
    inventory instanceof TroveSnapshot ? inventory.holdings.get(name) : undefined,
    inventory instanceof TroveSnapshot ? inventory.displayNames.get(name) : undefined
  ])
  return JSON.stringify({
    items, importedAt,
    server: inventory instanceof TroveSnapshot ? inventory.server : undefined,
    isV5: supportsSeasonSearch(inventory)
  })
}

export function troveLevelMatch(holding: TroveHolding, item?: GearPlannerItem) {
  if (!item) return 'match'
  if (holding.minimumLevel !== undefined && holding.minimumLevel !== item.minimumLevel) return 'different'
  if (holding.gameItemId !== undefined && item.source.catalogId !== undefined) {
    if (holding.gameItemId === item.source.catalogId) return 'match'
    if (holding.gameItemId !== item.source.baseItemId) return 'different'
  }
  if (holding.minimumLevel === undefined && item.hasLevelVariants) return 'unknown'
  if (!item.sameLevelVariants) return 'match'
  const candidates = matchingVariantIds(item.sameLevelVariants, holding.effectNames)
  if (!candidates.includes(catalogIdentity(item))) return 'different'
  return candidates.length === 1 ? 'match' : 'unknown'
}

export function troveHardcoreSeasons(inventory: TroveInventory, item: GearPlannerItem) {
  if (!(inventory instanceof TroveSnapshot) || !inventory.isV5) return []
  const copies = inventory.holdings.get(itemKey(item.source.name))
  if (!copies) return []
  return [...new Set(copies.flatMap(copy =>
    troveLevelMatch(copy, item) === 'match' ? reportedHardcoreSeasons(copy.effectNames) : []
  ))]
}

export function getTroveOwners(inventory: TroveInventory, entry: string | GearPlannerItem, season: string | null = null) {
  const key = itemKey(typeof entry === 'string' ? entry : entry.source.name)
  if (typeof entry !== 'string') {
    const holdings = inventory instanceof TroveSnapshot && inventory.holdings.get(key)
    if (holdings) {
      const matches = holdings.filter((h) =>
        troveLevelMatch(h, entry) === 'match' &&
        (!season || matchesHardcoreSeason(reportedHardcoreSeasons(h.effectNames), season))
      )
      return matches.length ? [...new Set(matches.map((h) => h.location).filter(Boolean))] : undefined
    }
    if (entry.hasLevelVariants || entry.sameLevelVariants) return undefined
  }
  return season ? undefined : inventory.get(key)
}

export function ownsTroveItem(inventory: TroveInventory, name: string | GearPlannerItem) {
  return getTroveOwners(inventory, name) !== undefined
}

export function addTroveOwner(inventory: Map<string, string[]>, name: string, owner: string) {
  const key = itemKey(name)
  if (!key) return
  const owners = inventory.get(key)
  if (!owners) inventory.set(key, owner ? [owner] : [])
  else if (owner && !owners.includes(owner)) owners.push(owner)
}

export function troveOwner(character: unknown, location: string, details: readonly string[] = []) {
  const shared = location === 'SharedBank' || location === 'SharedCrafting'
  const labels: Readonly<Record<string, string>> = { SharedBank: 'Shared Bank', SharedCrafting: 'Shared Crafting Bank' }
  const container = shared ? labels[location] : location
  const where = [container, ...details].filter(Boolean).join(' · ')
  if (shared) return where
  const name = typeof character === 'string' ? character.trim() : ''
  if (name && !/^[-—–]$/.test(name)) {
    if (where) {
      return name + ' (' + where + ')'
    }
    return name
  }
  return where
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isHolding(h: unknown): h is TroveHolding {
  return (
    isRecord(h) &&
    (h.gameItemId === undefined || (typeof h.gameItemId === 'number' && Number.isSafeInteger(h.gameItemId) && h.gameItemId > 0)) &&
    (h.effectNames === undefined || (Array.isArray(h.effectNames) && h.effectNames.every(name => typeof name === 'string'))) &&
    (h.installedAugments === undefined ||
      (Array.isArray(h.installedAugments) && h.installedAugments.every((name) => typeof name === 'string'))) &&
    typeof h.location === 'string' &&
    typeof h.character === 'string' &&
    (h.minimumLevel === undefined ||
      (typeof h.minimumLevel === 'number' && Number.isSafeInteger(h.minimumLevel) && h.minimumLevel > 0)) &&
    typeof h.quantity === 'number' &&
    Number.isSafeInteger(h.quantity) &&
    h.quantity > 0 &&
    (h.binding === 'character' || h.binding === 'transferable' || h.binding === 'unknown')
  )
}

function restoreEntry(inventory: TroveSnapshot, entry: unknown) {
  // Earlier v2 imports kept only the item names.
  if (typeof entry === 'string') {
    addTroveOwner(inventory, entry, '')
    return
  }
  if (!Array.isArray(entry)) return
  const fields: readonly unknown[] = entry
  const [name, owners, quantities, displayName] = fields
  if (typeof name !== 'string' || !Array.isArray(owners)) return
  const key = itemKey(name)
  addTroveOwner(inventory, key, '')
  if (typeof displayName === 'string' && key && itemKey(displayName) === key) {
    inventory.displayNames.set(key, displayName)
  }
  if (Array.isArray(quantities)) {
    const holdings = quantities.filter(isHolding)
    if (holdings.length) inventory.holdings.set(key, holdings)
  }
  for (const owner of owners) if (typeof owner === 'string') addTroveOwner(inventory, name, owner)
}

function restoreSnapshot(inventory: TroveSnapshot, saved: string) {
  const payload: unknown = JSON.parse(saved)
  const items = isRecord(payload) ? payload.items : payload
  if (!Array.isArray(items)) return
  if (isRecord(payload) && typeof payload.importedAt === 'string' && Number.isFinite(Date.parse(payload.importedAt))) {
    inventory.importedAt = payload.importedAt
  }
  if (isRecord(payload) && typeof payload.server === 'string') inventory.server = payload.server
  for (const entry of items) restoreEntry(inventory, entry)
  // Older snapshots predate the format flag. Only v5 recorded servers and per-copy effects.
  inventory.isV5 = isRecord(payload) && typeof payload.isV5 === 'boolean'
    ? payload.isV5
    : Boolean(inventory.server) || [...inventory.holdings.values()].some(rows => rows.some(row => row.effectNames?.length))
}

function legacyRows(holdings: unknown): readonly unknown[] {
  if (Array.isArray(holdings)) return holdings
  if (!isRecord(holdings)) return []
  return Object.entries(holdings).map(([character, locations]) => ({ character, locations }))
}

function restoreLegacyHoldings(inventory: TroveSnapshot, name: string, entry: unknown) {
  const rows = legacyRows(isRecord(entry) ? entry.byCharacter : undefined)
  if (!rows.length) addTroveOwner(inventory, name, '')
  for (const row of rows) {
    if (!isRecord(row) || !isRecord(row.locations)) continue
    for (const [location, qty] of Object.entries(row.locations)) {
      if (typeof qty === 'number' && qty > 0)
        inventory.record(
          name,
          troveOwner(row.character, location),
          row.character,
          qty,
          isRecord(entry) ? entry.binding : undefined
        )
    }
  }
}

export function readTroveInventory(): TroveSnapshot {
  const inventory = new TroveSnapshot()
  try {
    const saved = localStorage.getItem(troveStorageKey)
    let missing: Set<string> | undefined
    if (saved !== null) {
      restoreSnapshot(inventory, saved)
      missing = new Set([...inventory].filter(([, owners]) => !owners.length).map(([key]) => key))
      if (!missing.size) return inventory
    }
    const legacy: unknown = JSON.parse(localStorage.getItem('troveData') ?? 'null')
    if (isRecord(legacy)) {
      for (const [name, entry] of Object.entries(legacy))
        if (!missing || missing.has(itemKey(name))) restoreLegacyHoldings(inventory, name, entry)
    }
  } catch {
    // Ownership can still be imported when browser storage is unavailable.
  }
  return inventory
}

export async function parseTroveCsv(text: string): Promise<TroveInventory> {
  const { default: Papa } = await import('papaparse')
  const parsed = Papa.parse<Record<string, string>>(text.trim(), {
    header: true,
    delimiter: ',',
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim()
  })
  if (!['Name', 'Quantity', 'Character', 'Location'].every((h) => parsed.meta.fields?.includes(h))) {
    throw new Error('Choose a Dungeon Helper Trove CSV with Name, Quantity, Character and Location columns.')
  }
  if (parsed.errors.length) throw new Error('The Trove CSV contains an invalid row. The previous inventory was kept.')
  const inventory = new TroveSnapshot()
  for (const row of parsed.data) {
    const quantity = Number(row.Quantity)
    if (!row.Name.trim() || !row.Quantity.trim() || !Number.isSafeInteger(quantity) || quantity < 0)
      throw new Error('The Trove CSV contains an invalid item name or quantity. The previous inventory was kept.')
    if (quantity > 0) {
      inventory.record(
        row.Name,
        troveOwner(row.Character, row.Location.trim(), row.Tab?.trim() ? ['Tab ' + row.Tab.trim()] : []),
        row.Character,
        quantity,
        row.Binding,
        troveMinimumLevel(row.MinimumLevel ?? row.MinLevel)
      )
    }
  }
  return inventory
}
