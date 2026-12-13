import { hardcoreSeasonForEffect } from './hardcoreSeasons'
import { isMythicBoostName, mythicEffectNames } from './mythicCrafting'
import { TroveSnapshot, troveMinimumLevel, troveOwner } from './trove.ts'

interface TroveSlottedAugment {
  name: string
  description?: string
  socket?: string
}

export interface TroveEquippedItem {
  server?: string
  character: string
  name: string
  slots: string[]
  gameItemId?: number
  minimumLevel?: number
  upgrades?: readonly string[]
  effectNames?: readonly string[]
  slottedAugments?: readonly TroveSlottedAugment[]
}

export const troveServerFolders = ['Shadowdale', 'Thrane', 'Cormyr', 'Moonsea']
const serverNames = new Set(troveServerFolders.map((name) => name.toLowerCase()))

export const pendingTroveEquippedKey = 'yourddo:gear-planner:trove-equipped-pending:v1'
export const emptyTroveEquipped: readonly TroveEquippedItem[] = []

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

function gameRecordId(value: unknown): number | undefined {
  const id = typeof value === 'string' && /^(?:0x[\da-f]+|\d+)$/i.test(value.trim()) ? Number(value) : value
  return typeof id === 'number' && Number.isInteger(id) && id > 0 && id <= 0xffffffff ? id : undefined
}

function isSlottedAugment(value: unknown): value is TroveSlottedAugment {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    isText(value.name) &&
    (!('description' in value) || isText(value.description)) &&
    (!('socket' in value) || isText(value.socket))
  )
}

function isEquippedItem(value: unknown): value is TroveEquippedItem {
  return (
    typeof value === 'object' &&
    value !== null &&
    (!('server' in value) || isText(value.server)) &&
    'character' in value &&
    typeof value.character === 'string' &&
    'name' in value &&
    typeof value.name === 'string' &&
    value.name.trim() !== '' &&
    'slots' in value &&
    Array.isArray(value.slots) &&
    value.slots.every((slot: unknown) => typeof slot === 'string') &&
    (!('gameItemId' in value) || (typeof value.gameItemId === 'number' && gameRecordId(value.gameItemId) !== undefined)) &&
    (!('effectNames' in value) || (Array.isArray(value.effectNames) && value.effectNames.every(isText))) &&
    (!('upgrades' in value) || (Array.isArray(value.upgrades) && value.upgrades.every(isText))) &&
    (!('slottedAugments' in value) ||
      (Array.isArray(value.slottedAugments) && value.slottedAugments.every(isSlottedAugment))) &&
    (!('minimumLevel' in value) ||
      (typeof value.minimumLevel === 'number' && Number.isSafeInteger(value.minimumLevel) && value.minimumLevel > 0))
  )
}

export function readPendingTroveEquipped(raw: string | undefined): readonly TroveEquippedItem[] {
  try {
    const rows: unknown = JSON.parse(raw ?? 'null')
    return Array.isArray(rows) ? rows.filter(isEquippedItem) : emptyTroveEquipped
  } catch {
    return emptyTroveEquipped
  }
}

// Trove repeats "Name" in effects, tabs and metadata. Only inventory rows represent owned items.
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object')
  return value as Record<string, unknown>
}

function optionalRecord(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? record(value) : {}
}

function equippedModifications(name: string, { Effects, AugmentSlots }: Readonly<Record<string, unknown>>) {
  const upgrades = new Set<string>()
  const version = /\(([^()]*\bUpgraded|Unsuppressed)\)\s*$/i.exec(name)?.[1]
  if (version) upgrades.add(version)
  const effectNames = (Array.isArray(Effects) ? Effects : [])
    .map((effect) => {
      const row = optionalRecord(effect)
      const id = gameRecordId(row.EffectId ?? row.effectId ?? row.Id ?? row.WeenieId ?? effect)
      const label = row.Name ?? row.name
      return hardcoreSeasonForEffect(id, label ?? effect) ?? (id === undefined ? undefined : mythicEffectNames.get(id)) ?? label
    })
    .filter(isText)
    .map((label) => label.trim())
  for (const label of effectNames) {
    if (isMythicBoostName(label) || /^(?:Reaper Enchantment:\s*\S|Bound and Attuned$)/i.test(label))
      upgrades.add(label)
  }
  const slottedAugments: TroveSlottedAugment[] = (Array.isArray(AugmentSlots) ? AugmentSlots : []).flatMap(
    (value: unknown) => {
      const slot = optionalRecord(value)
      const { Name: augment, Description: description } = optionalRecord(slot.Effect)
      if (!isText(augment)) return []
      const colorSlot = isText(slot.Color) ? slot.Color + ' Augment Slot' : undefined
      const socket = isText(slot.Name) ? slot.Name : colorSlot
      return [{ name: augment.trim(), ...(socket && { socket: socket.trim() }), ...(isText(description) && { description: description.trim() }) }]
    }
  )
  return {
    ...(upgrades.size && { upgrades: [...upgrades] }),
    ...(effectNames.length && { effectNames }),
    ...(slottedAugments.length && { slottedAugments })
  }
}

function itemDetails(where: string, row: Record<string, unknown>, bankDetails: readonly string[]) {
  const { Tab, Row, Column, EquipsTo } = row
  const details = [...bankDetails]
  if (where === 'Inventory') {
    if (typeof Tab === 'number') details.push('Tab ' + String(Tab))
    if (typeof Row === 'number' && typeof Column === 'number')
      details.push(`Row ${String(Row)}, column ${String(Column)}`)
  } else if (
    where === 'Equipped' &&
    Array.isArray(EquipsTo) &&
    EquipsTo.length === 1 &&
    typeof EquipsTo[0] === 'string'
  ) {
    details.push(EquipsTo[0])
  }
  return details
}

function collectItems(
  rows: unknown,
  inventory: TroveSnapshot,
  character: unknown,
  location: string,
  bankDetails: readonly string[] | ((item: Record<string, unknown>) => readonly string[]) = [],
  equipped?: TroveEquippedItem[],
  scannedCharacters?: Set<string>
) {
  if (!Array.isArray(rows)) throw new Error('Expected an item list')
  for (const row of rows) {
    const item = record(row)
    const { Name, Quantity, CharacterName, Container, Binding } = item
    if (typeof Name !== 'string' || !Name.trim()) throw new Error('Expected an item name')
    if (Quantity !== undefined && (typeof Quantity !== 'number' || !Number.isSafeInteger(Quantity) || Quantity < 0)) {
      throw new Error('Expected a numeric quantity')
    }
    const owner = character ?? CharacterName
    if (isText(owner)) scannedCharacters?.add(owner.trim().toLowerCase())
    // Equipped and other single items can omit Quantity.
    if (Quantity !== undefined && Quantity <= 0) continue
    const where = location === 'Inventory' && Container === 'Equipped' ? 'Equipped' : location
    const minimumLevel = troveMinimumLevel(item.MinimumLevel ?? item.MinLevel)
    const modifications = equippedModifications(Name, item)
    // Trove ItemId identifies the instance. WeenieId identifies its game record.
    const gameItemId = gameRecordId(item.WeenieId)
    if (where === 'Equipped' && equipped) {
      const { EquipsTo } = item
      const slots = Array.isArray(EquipsTo) ? EquipsTo : [EquipsTo]
      equipped.push({
        character: typeof owner === 'string' && !/^[-—–]$/.test(owner.trim()) ? owner.trim() : '',
        name: Name.trim(),
        ...(gameItemId !== undefined && { gameItemId }),
        slots: slots.filter((slot): slot is string => typeof slot === 'string' && slot.trim() !== ''),
        ...(minimumLevel !== undefined && { minimumLevel }),
        ...modifications
      })
    }
    const details = itemDetails(where, item, typeof bankDetails === 'function' ? bankDetails(item) : bankDetails)
    inventory.record(
      Name,
      troveOwner(owner, where, details),
      owner,
      Quantity ?? 1,
      Binding,
      minimumLevel,
      { gameItemId, installedAugments: modifications.slottedAugments?.map((augment) => augment.name), effectNames: modifications.effectNames }
    )
  }
}

function collectBank(bank: unknown, inventory: TroveSnapshot, character: unknown, location: string) {
  const snapshot = record(bank)
  const tabs = record(snapshot.Tabs)
  if (Object.hasOwn(snapshot, 'Items')) {
    // Newer snapshots list items once at bank level. Tab reports describe scan progress.
    collectItems(Object.values(record(snapshot.Items)), inventory, character, location, ({ TabName, TabIId }) => {
      if (typeof TabName === 'string' && TabName.trim()) return [TabName.trim()]
      const id = typeof TabIId === 'string' || typeof TabIId === 'number' ? String(TabIId) : ''
      const name = id && Object.hasOwn(tabs, id) ? record(tabs[id]).Name : undefined
      return typeof name === 'string' && name.trim() ? [name.trim()] : []
    })
    return
  }

  for (const tab of Object.values(tabs)) {
    const { Name, Pages } = record(tab)
    for (const [pageNumber, page] of Object.entries(record(Pages))) {
      const details = typeof Name === 'string' && Name.trim() ? [Name.trim()] : []
      details.push('Page ' + pageNumber)
      collectItems(record(page).Items, inventory, character, location, details)
    }
  }
}

function collectSnapshotBanks(
  fileName: string,
  data: Record<string, unknown>,
  inventory: TroveSnapshot,
  character?: string
) {
  const banks: Record<string, string> =
    fileName.toLowerCase() === 'account.json'
      ? { SharedBank: 'SharedBank', CraftingBank: 'SharedCrafting' }
      : { PersonalBank: 'Bank', ReincarnationBank: 'Reincarnation Cache' }
  const present = Object.keys(banks).filter((key) => data[key] != null)
  if (!present.length) throw new Error('Missing bank data')
  for (const key of present) collectBank(data[key], inventory, character, banks[key])
}

export async function importTroveV5(files: readonly File[]) {
  const snapshots = files.filter((f) => /^(?:account|.*-(?:bank|inventory))\.json$/i.test(f.name))
  if (!snapshots.length)
    throw new Error(
      'No Trove v5 snapshots found. Choose your server folder or select its inventory and bank JSON files.'
    )
  const servers = new Set<string>()
  for (const file of snapshots) {
    const folders = (file.webkitRelativePath ?? '').toLowerCase().split('/').slice(0, -1)
    const root = folders.indexOf('trove')
    const server = root >= 0 ? folders[root + 1] : folders.find((folder) => serverNames.has(folder))
    if (server) servers.add(server)
  }
  if (servers.size > 1)
    throw new Error(
      'Snapshots from multiple servers were found. Choose one server folder. Your previous inventory was kept.'
    )
  const filenames = new Set(snapshots.map(file => file.name.toLowerCase()))
  if (filenames.size !== snapshots.length)
    throw new Error('Duplicate Trove snapshot. Select files from one server and one export.')
  const inventory = new TroveSnapshot()
  const equipped: TroveEquippedItem[] = []
  const scannedCharacters = new Set<string>()
  // Read one snapshot at a time. An account bank alone can be several megabytes.
  async function importSnapshot(file: File) {
    try {
      const data = record(JSON.parse((await file.text()).replace(/^\uFEFF/, '')))
      const character = typeof data.Name === 'string' && data.Name.trim() ? data.Name : undefined
      if (/-inventory\.json$/i.test(file.name)) {
        if (character) scannedCharacters.add(character.trim().toLowerCase())
        collectItems(data.Inventory, inventory, character, 'Inventory', [], equipped, scannedCharacters)
      } else {
        collectSnapshotBanks(file.name, data, inventory, character)
      }
    } catch {
      throw new Error(`Could not read ${file.name} as a Trove v5 snapshot. Your previous inventory was kept.`)
    }
  }
  await snapshots.reduce((previous, file) => previous.then(() => importSnapshot(file)), Promise.resolve())
  const [server] = servers
  inventory.isV5 = true
  inventory.server = server
  return { inventory, equipped, scannedCharacters, server, fileCount: snapshots.length }
}

export function replaceScannedEquipment(
  previous: readonly TroveEquippedItem[],
  rows: readonly TroveEquippedItem[],
  scannedCharacters: ReadonlySet<string>,
  server?: string
) {
  const scanned = new Set([...scannedCharacters, ...rows.map((row) => row.character.toLowerCase())])
  const retained = previous.filter(row => row.server === server && !scanned.has(row.character.toLowerCase()))
  return [...retained, ...(server ? rows.map(row => ({ ...row, server })) : rows)]
}
