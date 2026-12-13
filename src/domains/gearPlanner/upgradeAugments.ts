import type { GearPlannerAugment } from './gearPlanner.types'
import { ownsTroveItem, supportsSeasonSearch, type TroveInventory } from './trove'

export const upgradeAugmentModes = ['all', 'none', 'owned'] as const
export type UpgradeAugmentMode = (typeof upgradeAugmentModes)[number]

const noAugments: readonly GearPlannerAugment[] = []

export function upgradeAugmentCandidates(
  augments: readonly GearPlannerAugment[],
  mode: UpgradeAugmentMode,
  inventory: TroveInventory
) {
  if (mode === 'all') return augments
  if (mode === 'owned' && supportsSeasonSearch(inventory))
    return augments.filter((augment) => ownsTroveItem(inventory, augment.name))
  return noAugments
}
