import { createContext, useContext } from 'react'
import type { TroveInventory } from './trove'
import { emptyTroveEquipped, type TroveEquippedItem } from './troveV5'
export const TroveContext = createContext<{
  importedAt?: string
  inventory: TroveInventory
  ownedOnly: boolean
  setOwnedOnly: (value: boolean) => void
  importFiles: (files: readonly File[], format: string) => Promise<string | undefined>
  pendingEquipped: readonly TroveEquippedItem[]
  clearPendingEquipped: (rows: readonly TroveEquippedItem[]) => void
}>({
  inventory: new Map(),
  ownedOnly: false,
  setOwnedOnly: () => undefined,
  importFiles: () => Promise.resolve(undefined),
  pendingEquipped: emptyTroveEquipped,
  clearPendingEquipped: () => undefined
})
export const useTroveInventory = () => useContext(TroveContext)
