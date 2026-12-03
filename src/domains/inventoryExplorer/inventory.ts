import { TroveSnapshot, type TroveHolding, type TroveInventory } from '../gearPlanner/trove'

export const storageLocations = [
  'Equipped',
  'Inventory',
  'Bank',
  'Shared Bank',
  'Shared Crafting Bank',
  'Reincarnation Cache',
  'Unknown'
]

const bindingLabels: Record<TroveHolding['binding'], string> = {
  character: 'Character-bound',
  transferable: 'Transferable',
  unknown: 'Binding unknown'
}

function storageLocation(location: string) {
  // A character name can have its own parenthesized suffix before the storage label.
  const opening = location.endsWith(')')
    ? location.indexOf('(', location.lastIndexOf(')', location.length - 2) + 1)
    : -1
  const place = opening < 0 || opening === location.length - 2 ? location : location.slice(opening + 1, -1)
  return storageLocations.find((key) => place === key || place.startsWith(key + ' ·')) ?? 'Unknown'
}

export function inventoryEntries(inventory: TroveInventory) {
  const snapshot = inventory instanceof TroveSnapshot ? inventory : undefined
  return [...inventory]
    .map(([id, locations]) => {
      const name = snapshot?.displayNames.get(id) ?? id
      const holdings = snapshot?.holdings.get(id)
      const legacyLocations = locations.length ? locations : ['']
      const rows = holdings?.length
        ? holdings
        : legacyLocations.map((location) => ({
            location,
            character: /^(.*?) \(/.exec(location)?.[1] ?? '',
            binding: 'unknown' as const,
            quantity: null
          }))
      return {
        id,
        name,
        rows: rows.map((row) => ({
          ...row,
          storage: storageLocation(row.location),
          bindingLabel: bindingLabels[row.binding]
        }))
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function filterInventory(
  entries: ReturnType<typeof inventoryEntries>,
  {
    query,
    character,
    storage,
    binding
  }: Readonly<{ query: string; character: string | null; storage: string | null; binding: string | null }>
) {
  const term = query.trim().toLowerCase()
  return entries.flatMap((item) => {
    if (!item.name.toLowerCase().includes(term)) return []
    const rows = item.rows.filter(
      (row) =>
        (!character || row.character === character) &&
        (!storage || row.storage === storage) &&
        (!binding || row.binding === binding)
    )
    if (!rows.length) return []
    const total = rows.some(({ quantity }) => quantity === null)
      ? null
      : rows.reduce((sum, { quantity }) => sum + (quantity ?? 0), 0)
    return [{ ...item, rows, total }]
  })
}
