import type { GearPlannerStandardSetDefinition } from './standardSetDefinitions.ts'
export const gearPlannerSlots = {
  eyes: 'Eyes',
  head: 'Head',
  neck: 'Neck',
  trinket: 'Trinket',
  armor: 'Armor',
  cloak: 'Cloak',
  wrists: 'Wrists',
  waist: 'Waist',
  feet: 'Feet',
  hands: 'Hands',
  firstFinger: 'First Finger',
  secondFinger: 'Second Finger',
  mainHand: 'Main Hand',
  offHand: 'Off Hand',
  quiver: 'Quiver',
  ironDefenderArmor: 'Iron Defender Armor',
  ironDefenderWeapon: 'Iron Defender Weapon',
  wolfCompanionArmor: 'Wolf Companion Armor',
  wolfCompanionWeapon: 'Wolf Companion Weapon'
} as const

export type GearPlannerSlot = (typeof gearPlannerSlots)[keyof typeof gearPlannerSlots]

export const gearPlannerCharacterSlots = [
  gearPlannerSlots.eyes,
  gearPlannerSlots.head,
  gearPlannerSlots.neck,
  gearPlannerSlots.trinket,
  gearPlannerSlots.armor,
  gearPlannerSlots.cloak,
  gearPlannerSlots.wrists,
  gearPlannerSlots.waist,
  gearPlannerSlots.feet,
  gearPlannerSlots.hands,
  gearPlannerSlots.firstFinger,
  gearPlannerSlots.secondFinger,
  gearPlannerSlots.mainHand,
  gearPlannerSlots.offHand,
  gearPlannerSlots.quiver
] as const satisfies readonly GearPlannerSlot[]

export const gearPlannerPetSlots = [
  gearPlannerSlots.ironDefenderArmor,
  gearPlannerSlots.ironDefenderWeapon,
  gearPlannerSlots.wolfCompanionArmor,
  gearPlannerSlots.wolfCompanionWeapon
] as const satisfies readonly GearPlannerSlot[]

export const allGearPlannerSlots = [...gearPlannerCharacterSlots, ...gearPlannerPetSlots] as const

export interface GearPlannerEffect {
  compound?: { name: string }
  procLines?: readonly string[]
  mythicName?: string
  discrepancyNotes?: readonly string[]
  name: string
  displayOnly?: boolean
  attackForms?: readonly string[]
  statModified?: string
  calculationValue?: number
  roundToNearest?: boolean
  modifier?: string | number
  bonus?: string | number
  stats?: readonly (string | number)[]
  notes?: string
  [key: string]: unknown
}

export interface GearPlannerAugmentSlot {
  slotTypes?: readonly string[]
  augmentType: string
  name?: string
  [key: string]: unknown
}

export interface GearPlannerSetBonus {
  id?: number
  name: string
  [key: string]: unknown
}

export interface GearPlannerBinding {
  type?: string
  to?: string
  from?: string
  [key: string]: unknown
}

export interface GearPlannerSourceItem {
  baseItemId?: number
  baseStats?: Record<string, unknown>
  blockingEffects?: readonly GearPlannerEffect[]
  discrepancyNotes?: readonly string[]
  blockedSlots?: readonly string[]
  catalogId?: number
  catalogSlots?: readonly GearPlannerSlot[]
  suppressedPowerRecipeId?: number
  suppressedPowerMaterials?: readonly import('./crafting').CraftingMaterial[]
  iconLayers?: readonly string[]
  name: string
  pageTitle?: string
  type?: string
  minLevel?: string | number
  absoluteMinLevel?: string | number
  icon?: string
  image?: string
  material?: string
  binding?: GearPlannerBinding
  enchantments?: readonly GearPlannerEffect[] | null
  catalogMythicRoll?: { name: string; effects: readonly GearPlannerEffect[] }
  augments?: readonly GearPlannerAugmentSlot[]
  setBonus?: readonly GearPlannerSetBonus[]
  dropLocations?: readonly Record<string, unknown>[] | null
  artifactType?: string
  upgradeable?: string
  grouping?: string
  [key: string]: unknown
}

export interface GearPlannerAugment {
  presentation?: { name: string; rows: GearPlannerEffect[] }[]
  fallbackDescription?: string
  searchLabels?: string[]
  discrepancyNotes?: readonly string[]
  clearSecondarySet?: boolean
  name: string
  slotTypes?: readonly string[]
  augmentType: string
  minLevel: number
  effectsAdded: readonly GearPlannerEffect[]
  setBonus?: readonly GearPlannerSetBonus[]
  source: Readonly<Record<string, unknown>>
}

export interface GearPlannerItem {
  sameLevelVariants?: Readonly<Record<string, string[]>>
  hasLevelVariants?: boolean
  alchemical?: { base: import('../alchemical/data').AlchemicalBase; source: GearPlannerSourceItem }
  slaveLordsBase?: import('../slaveLords/data').SlaveLordsBase
  crafts?: readonly import('./crafting.ts').EquippedCraft[]
  id: string
  slot: GearPlannerSlot
  sourceFile: string
  minimumLevel: number
  absoluteMinimumLevel?: number
  source: GearPlannerSourceItem
  essenceCrafting?: {
    kind: string
    itemCategoryId: string
  }
}

export interface GearPlannerFiligree {
  id: string
  name: string
  minimumLevel: number
  grouping?: string
  source: GearPlannerSourceItem
}

export interface GearPlannerCurse {
  discrepancyNotes?: readonly string[]
  id: string
  name: string
  type: string
  enchantments: readonly GearPlannerEffect[]
  source: Readonly<Record<string, unknown>>
}

export interface GearPlannerFiligreeSetDefinition extends GearPlannerStandardSetDefinition {
  source: Readonly<Record<string, unknown>>
}

export interface GearPlannerSourceDataset {
  fileName: string
  records: readonly GearPlannerSourceItem[]
}

export interface GearPlannerData {
  revision?: import('../../shared/data/loadDataset').DataRevision
  enchantmentNames?: readonly string[]
  augmentEnchantmentNames?: readonly string[]
  enchantmentAliases?: ReadonlyMap<string, string>
  crafting: import('./crafting.ts').GearCraftingData
  dampenedUpgrades?: ReadonlyMap<string, GearPlannerItem>
  suppressedPowerUpgrades?: ReadonlyMap<string, readonly GearPlannerItem[]>
  standardSets?: ReadonlyMap<string | number, GearPlannerStandardSetDefinition>
  sourceDatasets: readonly GearPlannerSourceDataset[]
  items: readonly GearPlannerItem[]
  itemsBySlot: Readonly<Record<GearPlannerSlot, readonly GearPlannerItem[]>>
  augments: readonly GearPlannerAugment[]
  curses: readonly GearPlannerCurse[]
  filigrees: readonly GearPlannerFiligree[]
  filigreeSetDefinitions: readonly GearPlannerFiligreeSetDefinition[]
  filigreeSetDefinitionByName: ReadonlyMap<string, GearPlannerFiligreeSetDefinition>
  reforging: import('./reforging.ts').GearPlannerReforgingData
  rawItemCount: number
  normalizedItemCount: number
  rejectedItemCount: number
}
