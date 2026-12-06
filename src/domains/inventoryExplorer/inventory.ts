import { legacyTroveCharacter, TroveSnapshot, type TroveHolding, type TroveInventory } from '../gearPlanner/trove'

export const storageLocations = [
  'Equipped',
  'Inventory',
  'Bank',
  'Shared Bank',
  'Shared Crafting Bank',
  'Reincarnation Cache',
  'Other locations'
]

const bindingLabels: Record<TroveHolding['binding'], string> = {
  character: 'Character-bound',
  transferable: 'Transferable',
  unknown: ''
}

function storageLocation(location: string) {
  const [container] = location.split(' · ', 1)
  if (storageLocations.includes(container)) return container
  if (!location.endsWith(')')) return 'Other locations'
  const [ownerAndContainer] = location.slice(0, -1).split(' · ', 1)
  return storageLocations.find((key) => ownerAndContainer.endsWith(' (' + key)) ?? 'Other locations'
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
            character: legacyTroveCharacter(location),
            binding: 'unknown' as const,
            minimumLevel: undefined,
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
