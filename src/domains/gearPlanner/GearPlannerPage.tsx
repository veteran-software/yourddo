import { catalogIdentity } from './troveVariants'
import { combinedLoadoutEffects } from './importedCharacter'
import CharacterImportPanel from './tools/CharacterImportPanel'
import { keyedEntries } from '../../shared/ui/keyedEntries'
import KnownDiscrepancies from '../../shared/items/KnownDiscrepancies'
import {
  violatesDruidicOath,
  characterAllowsItem,
  catalogWeaponTypes,
  enabledOwners,
  type GearOwner,
  ownerSlots,
  slotOwner
} from './character'
import { UpgradePathsTool, UpgradeResults } from './tools/UpgradePathsTool'
import { RegearResults } from './tools/RegearTool'
import type { RegearRequest } from './regear'
import type { PathRequest } from './upgradePaths'
import SuggestedAugments from './components/SuggestedAugments'
import SlotUpgrades from './components/SlotUpgrades'
import LoadoutComparison from './components/LoadoutComparison'
import AugmentsTool from './tools/AugmentsTool'
import FarmingTool from './tools/FarmingTool'
import BuildDataChangesTool from './tools/BuildDataChangesTool'
import { useBuildRevision } from './buildRevision'
import LevelMilestonesTool from './tools/LevelMilestonesTool'
import LevelRangeInputs, { type LevelRange } from './components/LevelRangeInputs'
import FocusStatEditor from './tools/FocusStatEditor'
import { applyRecommendedAugments, type AugmentSelection } from './augmentRecommendations'
import { useBrowserFocusRank } from './useBrowserFocusRank'
import CharacterSetupTool from './tools/CharacterSetupTool'
import { hardcoreSeasons, hardcoreSeasonFilters, matchesHardcoreSeason } from './hardcoreSeasons'
import { inventoryForServer, ownsTroveItem, supportsSeasonSearch } from './trove'
import { gearPlannerAugmentIdentity } from './augments'
import { TroveContext, useTroveInventory } from './troveContext'
import ItemMaterial from './components/ItemMaterial'
import SetBonusPreview from './components/SetBonusPreview'
import ItemSetLinks from './components/ItemSetLinks'
import CatalogSearch from './components/CatalogSearch'
import CandidateEquipmentDetails from './components/CandidateEquipmentDetails'
import GearPlannerGuide from './components/GearPlannerGuide'
import CandidateEnchantments from './components/CandidateEnchantments'
import FiligreeSetBrowser from './components/FiligreeSetBrowser'
import {
  TroveOwnership,
  OwnedFilter,
  TroveImport,
  TroveEquippedFeedback,
  type EquippedImportReport
} from './components/TroveInventory'
import { addTroveLoadouts, resolveTroveLoadouts } from './troveLoadouts'
import type { TroveEquippedItem } from './troveV5'
import { createCandidateComparison, matchesGearEffect, type GearFindTarget } from './finding'
import { useSlotView } from '../../shared/layout/plannerView'
import { PlannerViewToolbar } from '../../shared/layout/PlannerViewToolbar'
import classes from '../../shared/layout/PlannerWorkspace.module.css'
import workspace from '../../shared/layout/workspace.module.css'
import ItemCraftingSelector from './components/ItemCraftingSelector.tsx'
import ItemReplacementUpgrade from './components/ItemReplacementUpgrade'
import {
  ActionIcon,
  Autocomplete,
  Anchor,
  Checkbox,
  Badge,
  SegmentedControl,
  Alert,
  Button,
  Center,
  Group,
  Loader,
  Menu,
  Modal,
  Notification,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
  TextInput,
  Title,
  Tooltip,
  UnstyledButton
} from '@mantine/core'
import {
  IconArrowsDiff,
  IconCopy,
  IconHistory,
  IconColumns2,
  IconUserCog,
  IconMapPin,
  IconRoute,
  IconAlertTriangle,
  IconSearch,
  IconArrowLeft,
  IconChevronRight,
  IconChevronDown,
  IconChevronUp,
  IconEyeglass,
  IconHelmet,
  IconDiamond,
  IconSparkles,
  IconShirt,
  IconJacket,
  IconBandage,
  IconGripHorizontal,
  IconRings,
  IconShoe,
  IconHandStop,
  IconSword,
  IconShield,
  IconSwords,
  IconArcheryArrow,
  IconReplace,
  IconCheck,
  IconLayersLinked,
  IconShare,
  IconListDetails,
  IconPencil,
  IconPlus,
  IconTrash,
  IconFlag,
  IconX
} from '@tabler/icons-react'
import {
  PlannerEditActions,
  PlannerHistoryTool,
  PlannerSaveWarning,
  RevealFilteredResults
} from '../../shared/layout/PlannerEditActions'
import { usePlannerAutosave } from '../../shared/layout/usePlannerAutosave'
import { usePlannerShortcuts } from '../../shared/layout/usePlannerShortcuts'
import { usePlannerHistory } from '../../shared/layout/usePlannerHistory'
import { useDeferredValue, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react'
import ItemIcon from '../../shared/items/ItemIcon.tsx'
import type { WorkspaceTool } from '../../shared/layout/WorkspaceLayout.tsx'
import WorkspaceLayout from '../../shared/layout/WorkspaceLayout.tsx'
import { InvalidEssenceCraftingDataError } from '../essenceCrafting/data.ts'
import { useEssenceCraftingCatalog } from '../essenceCrafting/useEssenceCraftingCatalog'
import { createCraftingCatalog } from '../../shared/layout/craftingSession'
import type { EssenceCraftingData } from '../essenceCrafting/essenceCrafting.types.ts'
import AugmentSlotSelector from './components/AugmentSlotSelector.tsx'
import CurseSelector from './components/CurseSelector.tsx'
import EssenceCraftingSelector from './components/EssenceCraftingSelector.tsx'
import FiligreeSlotSelector from './components/FiligreeSlotSelector.tsx'
import ReforgingSelector from './components/ReforgingSelector.tsx'
import { canApplyGearPlannerCurse } from './curses.ts'
import { InvalidGearPlannerDataError, loadGearPlannerData } from './data.ts'
import {
  normalizeBonusType,
  aggregateEffectSummary,
  collectEquippedEffects,
  conflictEligibleEffectSources,
  type GearPlannerEffectConflictResolution,
  type GearPlannerEffectSource,
  resolveEffectConflicts
} from './effects.ts'
import { getEssenceCraftedGearPlannerItems, isEssenceCraftedGearPlannerItem } from './essenceCrafting.ts'
import {
  collectSelectedGearPlannerFiligrees,
  isGearPlannerMinorArtifact,
  supportsGearPlannerFiligrees,
  type GearPlannerSelectedFiligree
} from './filigrees.ts'
import { type GearPlannerData, type GearPlannerEffect, type GearPlannerSlot, type GearPlannerItem } from './gearPlanner.types.ts'
import {
  allowsOffHand,
  occupiesBothHands,
  filterGearPlannerCandidates,
  matchingGearPlannerCandidates,
  sortGearPlannerCandidates,
  createEmptyGearPlannerEquipment,
  type GearPlannerCandidate,
  type GearPlannerEquipment,
  gearPlannerItemType,
  type GearPlannerSlottedFiligrees,
  type GearPlannerUnlockedFiligreeSlots,
  conflictsWithExclusiveItem,
  hasOtherGearPlannerMinorArtifact,
  prepareGearPlannerCandidates
} from './planner.ts'
import {
  equipmentWithReforgedSets,
  getEffectiveGearPlannerAugmentSlotsByItem,
  getGearPlannerEffectiveReforgingTier,
  gearPlannerReforgingRecipeForStage,
  gearPlannerReforgingStages
} from './reforging.ts'
import {
  createGearPlannerExport,
  restorePersistedGearPlannerState,
  serializeGearPlannerState,
  type GearPlannerRestoreIssue,
  loadGearPlannerState,
  gearPlannerSessionSave
} from './plannerStorage.ts'
import { type GearPlannerSetMembership, collectActiveSetEffectSources, resolveGearPlannerSetState } from './sets.ts'
import {
  activeGearPlannerSetup,
  addGearPlannerSetup,
  clearGearPlannerSetup,
  createDefaultGearPlannerState,
  createGearPlannerSetupId,
  deleteGearPlannerSetup,
  type GearPlannerSetup,
  duplicateGearPlannerSetup,
  nextSetupName,
  exchangeSetupAugments,
  equipGearPlannerSetupItem,
  gearPlannerMinimumLevel,
  gearPlannerMaximumLevel,
  type GearPlannerSetupsState,
  renameGearPlannerSetup,
  selectGearPlannerSetup,
  setGearPlannerSetupAugment,
  setGearPlannerSetupCurse,
  setGearPlannerSetupCraft,
  setGearPlannerSetupEssenceCraftingConfiguration,
  setGearPlannerSetupFiligree,
  setGearPlannerSetupReforgingState,
  setGearPlannerSetupUnlockedFiligreeSlots,
  updateGearPlannerSetupLevels,
  updateSetupCharacter,
  setImportedCharacter
} from './setups.ts'
import EnchantmentsTool, { EquippedEnchantmentList } from './tools/EnchantmentsTool.tsx'
import SharingTool, { ImportDetails } from './tools/SharingTool'
import { openGearPlannerLink } from './sharing'
import SetBonusesTool from './tools/SetBonusesTool.tsx'

type DataState =
  | { status: 'loading' }
  | { status: 'ready'; data: GearPlannerData; essenceData: EssenceCraftingData }
  | { status: 'error'; cause: unknown }

const pageSize = 50
const useGearCatalog = createCraftingCatalog(loadGearPlannerData)

const characterSlotLayout = [
  'Eyes',
  'Head',
  'Neck',
  'Trinket',
  'Armor',
  'Cloak',
  'Wrists',
  'Waist',
  'First Finger',
  'Feet',
  'Hands',
  'Second Finger',
  'Main Hand',
  'Off Hand',
  'Quiver'
] as const satisfies readonly GearPlannerSlot[]

const slotIcons = {
  Eyes: IconEyeglass,
  Head: IconHelmet,
  Neck: IconDiamond,
  Trinket: IconSparkles,
  Armor: IconShirt,
  Cloak: IconJacket,
  Wrists: IconBandage,
  Waist: IconGripHorizontal,
  'First Finger': IconRings,
  Feet: IconShoe,
  Hands: IconHandStop,
  'Second Finger': IconRings,
  'Main Hand': IconSword,
  'Off Hand': IconShield,
  'Iron Defender Armor': IconShield,
  'Iron Defender Weapon': IconSword,
  'Wolf Companion Armor': IconShield,
  'Wolf Companion Weapon': IconSword,
  Quiver: IconArcheryArrow
} satisfies Record<GearPlannerSlot, typeof IconSword>

function GearItemArt({
  item,
  slot,
  size
}: Readonly<{ item: GearPlannerItem; slot: GearPlannerItem['slot']; size: number }>) {
  const SlotIcon = slotIcons[slot]
  return (
    <span className={classes.itemArt} style={{ width: size, height: size }} aria-hidden>
      {item.source.iconLayers?.length ? (
        keyedEntries(item.source.iconLayers).map(({ key, value: src }) => (
          <img key={key} alt='' src={src} width={size} height={size} style={{ gridArea: '1 / 1' }} />
        ))
      ) : (
        <ItemIcon item={item.source} size={size} />
      )}
      <SlotIcon size='60%' stroke={1.6} />
    </span>
  )
}

function ItemCompendiumLink({ item }: Readonly<{ item: GearPlannerItem }>) {
  if (item.source.catalogId === undefined) return null
  return (
    <Anchor
      size='xs'
      href={'https://ddocompendium.com/w/' + encodeURIComponent(item.source.name)}
      target='_blank'
      rel='noreferrer'
    >
      DDO Compendium
    </Anchor>
  )
}

const itemMetadata = (item: GearPlannerItem, essenceMinimumLevel?: number) =>
  [
    `ML ${String(essenceMinimumLevel ?? item.minimumLevel)}`,
    isEssenceCraftedGearPlannerItem(item) ? 'Essence Crafted' : gearPlannerItemType(item),
    isGearPlannerMinorArtifact(item) ? 'Minor Artifact' : ''
  ]
    .filter(Boolean)
    .join(' · ')

interface EquipmentEditorProps {
  findSlotUpgrades: () => void
  setup: GearPlannerSetup
  inline: boolean
  sets: readonly string[]
  openSet: (name: string) => void
  initialFiligreeSlot?: number
  onFiligreeClose: () => void
  collapsed: boolean
  slot: GearPlannerSlot
  item: GearPlannerItem
  data: GearPlannerData
  essenceData: EssenceCraftingData
  effects: readonly GearPlannerEffectSource[]
  conflictSources: readonly GearPlannerEffectSource[]
  conflicts: GearPlannerEffectConflictResolution
  slottedAugments: import('./planner.ts').GearPlannerSlottedAugments
  slottedCurses: import('./planner.ts').GearPlannerSlottedCurses
  slottedFiligrees: GearPlannerSlottedFiligrees
  unlockedFiligreeSlots: GearPlannerUnlockedFiligreeSlots
  essenceCrafting: import('./essenceCrafting.ts').GearPlannerEssenceCraftingConfigurations
  reforging: import('./reforging.ts').GearPlannerReforgingState
  effectiveAugmentSlots: Readonly<Record<string, readonly import('./gearPlanner.types.ts').GearPlannerAugmentSlot[]>>
  openBrowser: (slot: GearPlannerSlot) => void
  replaceItem: (item: GearPlannerItem) => void
  clearSlot: (slot: GearPlannerSlot) => void
  setAugment: (itemId: string, slotIndex: number, augment: GearPlannerData['augments'][number] | null) => void
  setCraft: (itemId: string, system: string, choiceId: string | null) => void
  setCurse: (itemId: string, curseId: string | null) => void
  setFiligree: (itemId: string, slotIndex: number, filigree: GearPlannerData['filigrees'][number] | null) => void
  setUnlockedFiligreeSlots: (itemId: string, count: number) => void
  setEssenceConfiguration: (itemId: string, update: import('./planner.ts').GearPlannerEssenceCraftingUpdate) => void
  setReforging: (
    itemId: string,
    stage: import('./reforging.ts').GearPlannerReforgingStage,
    update: import('./reforging.ts').GearPlannerReforgingStageState | null
  ) => void
}

const EquipmentEditor = ({
  findSlotUpgrades,
  setup,
  inline,
  sets,
  openSet,
  initialFiligreeSlot,
  onFiligreeClose,
  collapsed,
  slot,
  item,
  data,
  essenceData,
  effects,
  conflictSources,
  conflicts,
  slottedAugments,
  slottedCurses,
  slottedFiligrees,
  unlockedFiligreeSlots,
  essenceCrafting,
  reforging,
  effectiveAugmentSlots,
  openBrowser,
  replaceItem,
  clearSlot,
  setAugment,
  setCurse,
  setCraft,
  setFiligree,
  setUnlockedFiligreeSlots,
  setEssenceConfiguration,
  setReforging
}: EquipmentEditorProps) => (
  <Stack gap='md' p={inline ? 'xs' : 'md'} data-testid='gear-item-editor'>
    <div className={classes.itemHeader}>
      <Group wrap='nowrap' miw={0}>
        <GearItemArt item={item} slot={slot} size={46} />
        <Stack gap={2} miw={0}>
          <Title order={3} size='h4'>
            {item.source.name}
          </Title>
          <Group gap='xs'>
            <Text c='dimmed' size='sm'>
              {itemMetadata(item, essenceCrafting[item.id]?.minimumLevel)}
            </Text>
            <ItemCompendiumLink item={item} />
            <ItemMaterial item={item} selectedMaterial={essenceCrafting[item.id]?.material} />
          </Group>
          {violatesDruidicOath(setup.character, item, essenceCrafting[item.id]?.material) && (
            <Text size='xs' c='orange'>
              Violates Druidic Oath. Change the gear or allow metal in Character Setup.
            </Text>
          )}
          <ItemSetLinks names={sets} onOpen={openSet} />
          <TroveOwnership name={item} />
        </Stack>
      </Group>
      <Group gap='xs'>
        <ItemReplacementUpgrade key={item.id} item={item} setup={setup} data={data} onReplace={replaceItem} />
        <Button
          size='xs'
          variant='light'
          leftSection={<IconReplace size={15} />}
          onClick={() => {
            openBrowser(slot)
          }}
        >
          Change item
        </Button>
        <Button size='xs' variant='light' leftSection={<IconRoute size={15} />} onClick={findSlotUpgrades}>
          Find upgrades
        </Button>
        <Button
          size='xs'
          variant='subtle'
          color='red'
          aria-label={`Clear ${slot} from equipment`}
          onClick={() => {
            clearSlot(slot)
          }}
        >
          Unequip
        </Button>
      </Group>
    </div>
    <div id={'gear-item-details-' + slot.replaceAll(' ', '-')} hidden={collapsed}>
      {!collapsed && (
        <Stack gap='md'>
          <KnownDiscrepancies notes={item.source.discrepancyNotes} />
          <div className={classes.editorSections}>
            {effects.length > 0 && (
              <div className={classes.effects}>
                <EquippedEnchantmentList
                  compact={inline}
                  sources={effects}
                  conflicts={conflicts}
                  label={`${slot} enchantments`}
                />
              </div>
            )}
            <Stack gap='md' miw={0}>
              <ReforgingSelector
                item={item}
                data={data.reforging}
                selected={reforging[item.id]}
                onChange={(stage, update) => {
                  setReforging(item.id, stage, update)
                }}
              />
              {(effectiveAugmentSlots[item.id] ?? []).map((augmentSlot, slotIndex) => (
                <AugmentSlotSelector
                  data={data}
                  essenceData={essenceData}
                  conflicts={conflicts}
                  hostLevel={essenceCrafting[item.id]?.minimumLevel ?? item.minimumLevel}
                  openSet={openSet}
                  key={`${item.id}-${String(slotIndex)}`}
                  item={item}
                  slotIndex={slotIndex}
                  augmentSlot={augmentSlot}
                  augments={data.augments}
                  enchantmentNames={data.augmentEnchantmentNames}
                  conflictSources={conflictSources}
                  setup={setup}
                  selected={slottedAugments[item.id]?.[slotIndex] ?? null}
                  onChange={(augment) => {
                    setAugment(item.id, slotIndex, augment)
                  }}
                />
              ))}

              <ItemCraftingSelector
                key={`crafting-${item.id}`}
                item={item}
                data={data.crafting}
                onChange={(system, choiceId) => {
                  setCraft(item.id, system, choiceId)
                }}
              />
              {canApplyGearPlannerCurse(item) ? (
                <CurseSelector
                  item={item}
                  curses={data.curses}
                  selected={slottedCurses[item.id] ?? null}
                  conflictSources={conflictSources}
                  onChange={(curseId) => {
                    setCurse(item.id, curseId)
                  }}
                />
              ) : null}
              {isEssenceCraftedGearPlannerItem(item) && essenceCrafting[item.id] ? (
                <EssenceCraftingSelector
                  character={setup.character}
                  item={item}
                  data={essenceData}
                  configuration={essenceCrafting[item.id]}
                  curse={slottedCurses[item.id] ?? null}
                  onMinimumLevelChange={(minimumLevel) => {
                    setEssenceConfiguration(item.id, { kind: 'minimum-level', minimumLevel })
                  }}
                  onMaterialChange={(material) => {
                    setEssenceConfiguration(item.id, { kind: 'material', material })
                  }}
                  onBaseTraitChange={(baseTrait) => {
                    setEssenceConfiguration(item.id, { kind: 'base-trait', baseTrait })
                  }}
                  onAffixChange={(position, enhancementId) => {
                    setEssenceConfiguration(item.id, { kind: 'affix', position, enhancementId })
                  }}
                />
              ) : null}
              {supportsGearPlannerFiligrees(item) ? (
                <FiligreeSlotSelector
                  initialSlotIndex={initialFiligreeSlot}
                  onClose={onFiligreeClose}
                  item={item}
                  filigrees={data.filigrees}
                  slottedFiligrees={slottedFiligrees}
                  unlockedFiligreeSlots={unlockedFiligreeSlots}
                  onChange={(slotIndex, filigree) => {
                    setFiligree(item.id, slotIndex, filigree)
                  }}
                  onUnlockedSlotCountChange={(count) => {
                    setUnlockedFiligreeSlots(item.id, count)
                  }}
                />
              ) : null}
            </Stack>
          </div>
        </Stack>
      )}
    </div>
  </Stack>
)

interface ItemBrowserProps extends Pick<EquipmentEditorProps, 'effectiveAugmentSlots' | 'essenceCrafting' | 'openSet'> {
  setup: GearPlannerSetup
  recommendationEffects: readonly GearPlannerEffectSource[]
  memberships: readonly GearPlannerSetMembership[]
  equippedFiligrees: readonly GearPlannerSelectedFiligree[]
  openFiligree: (host: GearPlannerSelectedFiligree) => void
  missingWeaponFilters: readonly string[]
  catalogItems: readonly GearPlannerCandidate[]
  target?: GearFindTarget
  slots: readonly GearPlannerSlot[]
  finding: boolean
  showConflicts: boolean
  onShowConflicts: (value: boolean) => void
  hideFilledSlots: boolean
  onHideFilledSlots: (value: boolean) => void
  comparison: ReturnType<typeof createCandidateComparison>
  slot: GearPlannerSlot
  data: GearPlannerData
  equipment: GearPlannerEquipment
  minimumLevel: number
  maximumLevel: number
  equip: (slot: GearPlannerSlot, item: GearPlannerItem | null, augments?: readonly AugmentSelection[]) => void
  onEquipmentRejected: (message: string) => void
  updateLevels: (update: { minimumLevel?: number; maximumLevel?: number }) => void
}

function incumbentSetLabel(
  memberships: readonly GearPlannerSetMembership[],
  incumbent: GearPlannerItem | null,
  setName: string | null
) {
  if (!incumbent || !setName) return undefined
  const inSet = memberships.some(
    (membership) =>
      membership.category === 'equipped-item' && membership.itemId === incumbent.id && membership.setName === setName
  )
  return inSet ? `Member of ${setName}` : `Outside ${setName}`
}

function candidateSlotLabel(equipped: boolean, incumbent: GearPlannerItem | null) {
  if (equipped) return 'Currently equipped'
  return incumbent ? `Replaces ${incumbent.source.name}` : 'Empty slot'
}

function emptyCatalogMessage(slot: string | null, mainHand: GearPlannerItem | null) {
  if (slot === 'Off Hand' && mainHand && occupiesBothHands(mainHand)) {
    return `${mainHand.source.name} occupies both hands. Change your main-hand weapon to equip an off-hand item.`
  }
  return 'No equipment matches these filters.'
}

function equipDestinationKeys(candidates: readonly GearPlannerCandidate[]) {
  const keys = new Map<GearPlannerItem, string>()
  const mainHand = new Map<string, GearPlannerItem>()
  for (const { item } of candidates) {
    if (item.slot === 'First Finger' || item.slot === 'Second Finger') keys.set(item, 'finger:' + catalogIdentity(item))
    if (item.slot === 'Main Hand') mainHand.set(catalogIdentity(item), item)
  }
  // Keep the shared weapon card even when the current loadout leaves only one available hand.
  for (const { item } of candidates) {
    if (item.slot !== 'Off Hand') continue
    const identity = catalogIdentity(item)
    const other = mainHand.get(identity)
    if (other) {
      const key = 'hand:' + identity
      keys.set(other, key)
      keys.set(item, key)
    }
  }
  return keys
}

type BrowserResult = ReturnType<typeof useBrowserFocusRank>['results'][number]

function hasDestinationCrafts(destinations: readonly BrowserResult[], setup: GearPlannerSetup) {
  return destinations.length > 1 && destinations.some(({ candidate: { item } }) => {
    const current = setup.equipment[item.slot]
    return current?.id === item.id &&
      Boolean(setup.essenceCrafting[item.id] || setup.reforging[item.id] || current.crafts?.length)
  })
}

function FocusMatch({ matches }: Readonly<Pick<BrowserResult, 'matches'>>) {
  if (!matches.length) return null
  return (
    <Text size='xs' c='dimmed'>
      Focus match ·{' '}
      {matches.map(({ name, position, text }) => `#${position.toString()} ${name} ${text}`).join(' · ')}
    </Text>
  )
}

function CandidateRecipes({ candidate, query, bonusType, exact }: Readonly<{
  candidate: GearPlannerCandidate
  query: string
  bonusType: string | null
  exact: boolean
}>) {
  const { item, effects } = candidate
  if ((!query && !bonusType) || !(item.essenceCrafting || item.slaveLordsBase)) return null
  const recipes = [...new Set(effects.flatMap(effect =>
    effect.craft && matchesGearEffect(effect, query, bonusType, exact) ? [effect.craft] : []
  ))]
  if (recipes.length > 1 && item.slaveLordsBase) {
    return (
      <details>
        <Text component='summary' size='xs'>{recipes.length} matching upgrades</Text>
        {recipes.map(recipe => <Text key={recipe} size='xs'>{recipe}</Text>)}
      </details>
    )
  }
  return recipes.map(recipe => <Text key={recipe} size='xs'>Craftable {recipe}</Text>)
}

const ItemBrowser = ({
  memberships,
  openSet,
  equippedFiligrees,
  openFiligree,
  catalogItems,
  setup,
  recommendationEffects,
  missingWeaponFilters,
  effectiveAugmentSlots,
  essenceCrafting,
  target,
  slots,
  finding,
  showConflicts,
  onShowConflicts,
  hideFilledSlots,
  onHideFilledSlots,
  comparison,
  slot,
  data,
  equipment,
  minimumLevel,
  maximumLevel,
  equip,
  onEquipmentRejected,
  updateLevels
}: ItemBrowserProps) => {
  const effectTarget = target?.kind === 'effect' ? target : undefined
  const [search, setSearch] = useState(effectTarget?.name ?? '')
  const [exactEffect, setExactEffect] = useState(target?.kind === 'effect')
  const [type, setType] = useState<string | null>(null)
  const [setName, setSetName] = useState<string | null>(target?.kind === 'item' ? target.name : null)
  const [visibleCount, setVisibleCount] = useState(pageSize)
  // Paint the first few cards before mounting the rest of the initial page.
  const initialPageSize = useDeferredValue(pageSize, finding ? 6 : pageSize)
  const renderCount = visibleCount === pageSize ? initialPageSize : visibleCount
  const [collapsedSheets, setCollapsedSheets] = useState<ReadonlySet<string>>(() => new Set())
  const [catalog, setCatalog] = useState(target?.kind === 'filigree' ? 'Filigrees' : 'Equipment')
  const [slotFilter, setSlotFilter] = useState<string | null>(null)
  const [bonusType, setBonusType] = useState<string | null>(effectTarget?.bonusType ?? null)
  const [season, setSeason] = useState<string | null>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [showFiltered, setShowFiltered] = useState(false)
  const [focusFirst, setFocusFirst] = useState(true)
  const { inventory, ownedOnly, setOwnedOnly } = useTroveInventory()
  const canSearchSeasons = supportsSeasonSearch(inventory)
  if (season && !canSearchSeasons) setSeason(null)
  const filtersId = useId()
  const filterSlot = finding ? slotFilter : slot
  const effectQuery = search.trim().toLowerCase()
  const eligibleCandidates = useMemo(() => {
    return catalogItems.filter(
      ({ item, seasons }) =>
        matchesHardcoreSeason(seasons, season) &&
        (finding || item.slot === slot) &&
        (item.slot !== 'Off Hand' || allowsOffHand(equipment['Main Hand'], item))
    )
  }, [catalogItems, equipment, finding, slot, season])
  const candidates = useMemo(
    () => (filterSlot ? eligibleCandidates.filter(({ item }) => item.slot === filterSlot) : eligibleCandidates),
    [eligibleCandidates, filterSlot]
  )
  const { enchantmentOptions, bonusTypes, types } = useMemo(() => {
    const names = data.enchantmentNames && new Set(data.enchantmentNames)
    const bonuses = new Set<GearPlannerEffect['bonus']>()
    const itemTypes = new Set<string>()
    for (const candidate of candidates) {
      itemTypes.add(candidate.type)
      for (const effect of candidate.effects) {
        if (effect.compound) names?.add(effect.compound.name)
        if (finding) bonuses.add(effect.bonus)
      }
    }
    if (canSearchSeasons) for (const name of hardcoreSeasons) names?.add(name)
    return {
      enchantmentOptions: names && [...names],
      bonusTypes: [...new Set(Array.from(bonuses, normalizeBonusType))].sort((a, b) => a.localeCompare(b)),
      types: [...itemTypes].sort((a, b) => a.localeCompare(b))
    }
  }, [data.enchantmentNames, candidates, canSearchSeasons, finding])
  const sets = useMemo(() => {
    const inRange = (level: number) => level >= minimumLevel && level <= maximumLevel
    const names = new Set(
      candidates.flatMap(({ item, sets: itemSets }) => (inRange(item.minimumLevel) ? itemSets : []))
    )
    if (finding && !slotFilter) {
      for (const augment of data.augments) {
        if (inRange(augment.minLevel)) for (const set of augment.setBonus ?? []) names.add(set.name)
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b))
  }, [candidates, data.augments, finding, slotFilter, minimumLevel, maximumLevel])
  useEffect(() => {
    if (setName && !sets.includes(setName) && !(target?.kind === 'item' && target.name === setName)) {
      setSetName(null)
    }
  }, [setName, sets, target])
  const setAugments =
    finding && setName && !slotFilter && !type && !bonusType && !season
      ? data.augments.filter(
          (augment) =>
            augment.setBonus?.some((set) => set.name === setName) &&
            augment.minLevel >= minimumLevel &&
            augment.minLevel <= maximumLevel &&
            (!ownedOnly || ownsTroveItem(inventory, augment.name)) &&
            (augment.name.toLowerCase().includes(effectQuery) ||
              augment.searchLabels?.some((label) => label.toLowerCase().includes(effectQuery)))
        )
      : []
  const availableCandidates = useMemo(
    () =>
      finding && hideFilledSlots ? eligibleCandidates.filter(({ item }) => !equipment[item.slot]) : eligibleCandidates,
    [eligibleCandidates, equipment, finding, hideFilledSlots]
  )
  const filtered = useMemo(
    () => {
      if (catalog === 'Filigrees') return []
      const inSlot = filterSlot ? availableCandidates.filter(({ item }) => item.slot === filterSlot) : availableCandidates
      return filterGearPlannerCandidates(inSlot, {
        search,
        minimumLevel,
        maximumLevel,
        type,
        setName,
        bonusType,
        exactEffect,
        inventory,
        ownedOnly,
        isConflicting: showConflicts ? undefined : comparison.isConflicting
      })
    },
    [
      availableCandidates,
      filterSlot,
      catalog,
      maximumLevel,
      minimumLevel,
      search,
      setName,
      type,
      bonusType,
      exactEffect,
      inventory,
      ownedOnly,
      showConflicts,
      comparison
    ]
  )

  const hidden = useMemo(() => {
    if (catalog === 'Filigrees') return []
    const visible = new Set(filtered)
    return matchingGearPlannerCandidates(availableCandidates, {
      search,
      exactEffect,
      minimumLevel: -Infinity,
      maximumLevel: Infinity,
      type: null,
      setName
    }).filter((candidate) => !visible.has(candidate))
  }, [catalog, availableCandidates, exactEffect, filtered, search, setName])
  const focusStats = setup.character.focusStats
  const availableAugments = useMemo(
    () =>
      ownedOnly && inventory.size
        ? data.augments.filter((augment) => ownsTroveItem(inventory, augment.name))
        : data.augments,
    [data.augments, inventory, ownedOnly]
  )
  const rankCandidates = useMemo(
    () => (showFiltered ? [...filtered, ...sortGearPlannerCandidates(hidden, inventory)] : filtered),
    [filtered, hidden, inventory, showFiltered]
  )
  const { results, pending: ranking } = useBrowserFocusRank({
    candidates: rankCandidates,
    focusFirst,
    setup,
    augments: availableAugments,
    data,
    effects: recommendationEffects
  })
  const hiddenCandidates = useMemo(() => new Set(showFiltered ? hidden : []), [hidden, showFiltered])
  const destinationKeys = useMemo(
    () => (finding ? equipDestinationKeys(catalogItems) : undefined),
    [catalogItems, finding]
  )
  const hiddenCount = useMemo(
    () => new Set(hidden.map(({ item }) => destinationKeys?.get(item) ?? item.id)).size,
    [hidden, destinationKeys]
  )
  const rows = useMemo(
    () =>
      Array.from(
        Map.groupBy<string, BrowserResult>(
          results,
          ({ candidate }) => destinationKeys?.get(candidate.item) ?? candidate.item.id
        )
      ),
    [results, destinationKeys]
  )

  useEffect(() => {
    setVisibleCount(pageSize)
    setShowFiltered(false)
  }, [
    search,
    exactEffect,
    minimumLevel,
    maximumLevel,
    type,
    setName,
    slotFilter,
    bonusType,
    ownedOnly,
    showConflicts,
    hideFilledSlots,
    season
  ])

  const changeSlotFilter = (value: string | null) => {
    setSlotFilter(value)
    setType(null)
    setBonusType(null)
  }
  const activeFilters = [
    {
      id: 'season',
      label: season,
      clear: () => {
        setSeason(null)
      }
    },
    {
      id: 'slot',
      label: slotFilter,
      clear: () => {
        setSlotFilter(null)
      }
    },
    {
      id: 'type',
      label: type,
      clear: () => {
        setType(null)
      }
    },
    {
      id: 'set',
      label: setName,
      clear: () => {
        setSetName(null)
      }
    },
    {
      id: 'bonus',
      label: bonusType && bonusType + ' bonus',
      clear: () => {
        setBonusType(null)
      }
    },
    {
      id: 'levels',
      label:
        (minimumLevel !== gearPlannerMinimumLevel || maximumLevel !== gearPlannerMaximumLevel) &&
        `ML ${String(minimumLevel)}–${String(maximumLevel)}`,
      clear: () => {
        updateLevels({ minimumLevel: gearPlannerMinimumLevel, maximumLevel: gearPlannerMaximumLevel })
      }
    },
    {
      id: 'conflicts',
      label: showConflicts && 'Include lesser items',
      clear: () => {
        onShowConflicts(false)
      }
    },
    {
      id: 'filled',
      label: hideFilledSlots && 'Hide filled slots',
      clear: () => {
        onHideFilledSlots(false)
      }
    },
    {
      id: 'owned',
      label: ownedOnly && 'Owned only',
      clear: () => {
        setOwnedOnly(false)
      }
    }
  ]
  const select = (item: GearPlannerItem, augments?: readonly AugmentSelection[]) => {
    const targetSlot = item.slot
    if (!slots.includes(targetSlot) || (!finding && targetSlot !== slot)) return
    if (conflictsWithExclusiveItem(equipment, item)) {
      onEquipmentRejected(item.source.name + ' is Exclusive. Only one copy can be equipped.')
      return
    }
    if (hasOtherGearPlannerMinorArtifact(equipment, targetSlot, item)) {
      onEquipmentRejected('Only one minor artifact can be equipped at a time.')
      return
    }
    equip(targetSlot, item, augments)
  }

  const itemCount = rows.length === 1 ? '1 item' : `${String(rows.length)} items`
  return (
    <Stack gap='md' p='md' data-testid='gear-item-browser'>
      {finding && (
        <SegmentedControl
          aria-label='Gear catalog'
          data={['Equipment', 'Filigrees']}
          value={catalog}
          onChange={setCatalog}
        />
      )}
      {catalog === 'Equipment' &&
        missingWeaponFilters.length > 0 &&
        (!filterSlot || filterSlot === 'Main Hand' || filterSlot === 'Off Hand') && (
          <Text size='sm' c='orange'>
            Saved weapon filter unavailable: {missingWeaponFilters.join(', ')}. Open Character setup to replace or clear
            it.
          </Text>
        )}
      {catalog === 'Filigrees' && (
        <FiligreeSetBrowser
          data={data}
          equipped={equippedFiligrees}
          openSlot={openFiligree}
          initialQuery={search}
          initialSet={target?.kind === 'filigree' ? target.name : undefined}
        />
      )}
      {catalog !== 'Filigrees' && (
        <>
          {enchantmentOptions ? (
            <Autocomplete
              label={exactEffect ? 'Exact enchantment' : 'Search items'}
              placeholder={finding ? 'Name, enchantment or set' : 'Name or effect'}
              data={enchantmentOptions}
              value={search}
              limit={30}
              clearable
              clearButtonProps={{ 'aria-label': 'Clear search' }}
              onChange={setSearch}
              onInput={() => {
                setExactEffect(false)
              }}
              onClear={() => {
                setExactEffect(false)
              }}
              onOptionSubmit={() => {
                setExactEffect(true)
              }}
            />
          ) : (
            <CatalogSearch
              label={exactEffect ? 'Exact enchantment' : 'Search items'}
              placeholder={finding ? 'Name, enchantment or set' : 'Name or effect'}
              value={search}
              onChange={(value) => {
                setExactEffect(false)
                setSearch(value)
              }}
            />
          )}
          <Group gap='xs'>
            <Text aria-live='polite' c='dimmed' size='sm'>
              {ranking ? 'Ranking gear by Focus Stats…' : itemCount}
            </Text>
            <RevealFilteredResults
              count={hiddenCount}
              revealed={showFiltered}
              onToggle={() => {
                setVisibleCount(pageSize)
                setShowFiltered(!showFiltered)
              }}
            />
            {finding && (
              <div className={classes.compactFilters}>
                <Button
                  size='compact-sm'
                  variant='light'
                  aria-expanded={filtersOpen}
                  aria-controls={filtersId}
                  onClick={() => {
                    setFiltersOpen(!filtersOpen)
                  }}
                >
                  Filters
                </Button>
                {activeFilters.map(
                  ({ id, label, clear }) =>
                    label && (
                      <Button
                        key={id}
                        size='compact-xs'
                        variant='default'
                        rightSection={<IconX size={12} aria-hidden />}
                        aria-label={'Remove filter: ' + label}
                        onClick={clear}
                      >
                        {label}
                      </Button>
                    )
                )}
              </div>
            )}
          </Group>
          <div id={filtersId} className={classes.browserFilters} data-compact={(finding && !filtersOpen) || undefined}>
            <SimpleGrid type='container' cols={{ base: 2, '35rem': 4 }} spacing='xs'>
              {finding && (
                <Select
                  label='Equipment slot'
                  placeholder='All slots'
                  clearable
                  data={slots}
                  value={slotFilter}
                  onChange={changeSlotFilter}
                />
              )}
              {finding && (
                <Select
                  searchable
                  label='Enchantment bonus type'
                  placeholder='All bonuses'
                  clearable
                  data={bonusTypes.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))}
                  value={bonusType}
                  onChange={setBonusType}
                />
              )}
              <Select
                label='Hardcore season'
                placeholder={canSearchSeasons ? 'No season filter' : 'Requires Trove v5 import'}
                disabled={!canSearchSeasons}
                clearable
                data={hardcoreSeasonFilters}
                value={season}
                onChange={setSeason}
              />
              <LevelRangeInputs minimumLevel={minimumLevel} maximumLevel={maximumLevel} updateLevels={updateLevels} />

              {types.length > 1 && (
                <Select
                  label='Item type'
                  placeholder='All types'
                  clearable
                  data={types}
                  value={type}
                  onChange={setType}
                />
              )}
              <Select
                searchable
                label='Item set'
                placeholder={setName ?? 'All sets'}
                clearable
                data={sets}
                value={setName}
                onChange={setSetName}
              />
            </SimpleGrid>
            <Group gap='md' role='group' aria-label='Item search options'>
              <Checkbox
                size='xs'
                label='Show conflicting or lesser items'
                checked={showConflicts}
                onChange={(e) => {
                  onShowConflicts(e.currentTarget.checked)
                }}
              />
              {finding && (
                <Checkbox
                  size='xs'
                  label='Hide filled slots'
                  checked={hideFilledSlots}
                  onChange={(event) => {
                    onHideFilledSlots(event.currentTarget.checked)
                  }}
                />
              )}
              <OwnedFilter />
              {Boolean(focusStats?.length) && (
                <Checkbox
                  size='xs'
                  label='Focus stats first'
                  checked={focusFirst}
                  onChange={(event) => {
                    setFocusFirst(event.currentTarget.checked)
                    setVisibleCount(pageSize)
                  }}
                />
              )}
            </Group>
          </div>
          {setName && <SetBonusPreview key={setName} compact={finding} definition={data.standardSets?.get(setName)} />}
          {setAugments.length > 0 && (
            <Stack gap={4}>
              <Text fw={600} size='sm'>
                Augments that grant this set
              </Text>
              {setAugments.map((augment) => (
                <Group gap='xs' key={gearPlannerAugmentIdentity(augment)}>
                  <Text size='sm'>
                    {augment.name} · {augment.augmentType} · ML {augment.minLevel}
                  </Text>
                  <TroveOwnership name={augment.name} />
                </Group>
              ))}
            </Stack>
          )}

          <ul className={classes.results} data-finder={finding || undefined}>
            {rows.slice(0, renderCount).map(([rowKey, destinations]) => {
              const { candidate } = destinations[0]
              const { item, sets: itemSets, craftGroups } = candidate
              const hasDestinations = destinationKeys?.has(item) ?? false
              const incumbent = equipment[item.slot]
              const equipped = incumbent?.id === item.id
              const essence = equipped ? essenceCrafting[item.id] : undefined
              const slotSpecificDetails = hasDestinationCrafts(destinations, setup)
              const setSources = craftGroups
                .filter((group) => !setName || group.sets.includes(setName))
                .map((group) => group.label)
              const collapsed = collapsedSheets.has(rowKey)
              const sheetId = `candidate-enchantments-${encodeURIComponent(item.id)}`
              const toggleLabel = `${collapsed ? 'Expand' : 'Collapse'} enchantments for ${item.source.name}${hasDestinations ? '' : ' in ' + item.slot}`
              return (
                <li key={rowKey} className={classes.result}>
                  <div className={classes.resultHeader}>
                    <GearItemArt item={item} slot={item.slot} size={36} />
                    <Stack gap={0} miw={0} flex={1}>
                      <Group gap={6}>
                        <Text fw={700} size='md'>
                          {item.source.name}
                        </Text>
                        {!hasDestinations && equipped && (
                          <Badge variant='light' color='teal' size='sm'>
                            Equipped
                          </Badge>
                        )}
                      </Group>
                      <Group gap='0.5em' style={{ rowGap: 0 }}>
                        <Text c='dimmed' size='xs'>
                          {[
                            finding && !hasDestinations ? item.slot : '',
                            itemMetadata(item, slotSpecificDetails ? undefined : essence?.minimumLevel)
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                        <ItemCompendiumLink item={item} />
                      </Group>
                      {candidate.seasons?.filter(name => matchesHardcoreSeason([name], season)).map(name => (
                        <Text key={name} size='xs'>Trove copy · {name}</Text>
                      ))}
                      {craftGroups.length > 0 && itemSets.length > 1 && !setName ? (
                        <details>
                          <Text component='summary' size='xs'>
                            {itemSets.length} possible sets
                          </Text>
                          <ItemSetLinks names={itemSets} onOpen={openSet} />
                        </details>
                      ) : (
                        <ItemSetLinks
                          names={setName && itemSets.includes(setName) ? [setName] : itemSets}
                          onOpen={openSet}
                        />
                      )}
                      <CandidateRecipes candidate={candidate} query={effectQuery} bonusType={bonusType} exact={exactEffect} />
                      <TroveOwnership name={item} season={season} />
                    </Stack>
                    {Boolean(item.source.enchantments?.length) && (
                      <Tooltip label={collapsed ? 'Expand enchantments' : 'Collapse enchantments'}>
                        <ActionIcon
                          type='button'
                          variant='subtle'
                          size='md'
                          aria-label={toggleLabel}
                          aria-expanded={!collapsed}
                          aria-controls={sheetId}
                          onClick={() => {
                            setCollapsedSheets((current) => {
                              const next = new Set(current)
                              if (next.has(rowKey)) next.delete(rowKey)
                              else next.add(rowKey)
                              return next
                            })
                          }}
                        >
                          {collapsed ? (
                            <IconChevronDown aria-hidden size={16} />
                          ) : (
                            <IconChevronUp aria-hidden size={16} />
                          )}
                        </ActionIcon>
                      </Tooltip>
                    )}
                  </div>
                  <fieldset
                    className={classes.equipDestinations}
                    aria-label={`Equip options for ${item.source.name}`}
                  >
                    {destinations
                      .toSorted((left, right) => left.candidate.item.slot.localeCompare(right.candidate.item.slot))
                      .map((destination) => {
                        const slotItem = destination.candidate.item
                        const current = equipment[slotItem.slot]
                        const alreadyEquipped = current?.id === slotItem.id
                        const membership = incumbentSetLabel(memberships, current, setName)
                        const slotSuffix = finding ? ' in ' + slotItem.slot : ''
                        const equipLabel = hasDestinations ? 'Equip to ' + slotItem.slot : 'Equip'
                        return (
                          <Stack key={slotItem.slot} role='group' aria-label={slotItem.slot} gap={4} align='flex-start'>
                            <Group gap={4}>
                              <Button
                                size='compact-sm'
                                variant='light'
                                aria-label={
                                  hasDestinations
                                    ? equipLabel + ': ' + slotItem.source.name
                                    : 'Equip ' + slotItem.source.name + slotSuffix
                                }
                                onClick={() => {
                                  select(slotItem)
                                }}
                              >
                                {equipLabel}
                              </Button>
                              {destination.augments.length > 0 && (
                                <Button
                                  size='compact-sm'
                                  variant='default'
                                  aria-label={hasDestinations ? `Equip to ${slotItem.slot} with augments` : undefined}
                                  onClick={() => {
                                    select(slotItem, destination.augments)
                                  }}
                                >
                                  Equip with augments
                                </Button>
                              )}
                            </Group>
                            {finding && (hasDestinations || !alreadyEquipped || membership) && (
                              <Text size='xs' c='dimmed'>
                                {[candidateSlotLabel(alreadyEquipped, current), membership].filter(Boolean).join(' · ')}
                              </Text>
                            )}
                            {hiddenCandidates.has(destination.candidate) && (
                              <Badge variant='outline' color='gray' size='sm'>
                                Outside filters
                              </Badge>
                            )}
                            {slotSpecificDetails && (
                              <CandidateEquipmentDetails
                                item={slotItem}
                                material={essenceCrafting[slotItem.id]?.material}
                                sockets={effectiveAugmentSlots[slotItem.id] ?? slotItem.source.augments ?? []}
                                setSources={setSources}
                              />
                            )}
                            {slotSpecificDetails && essenceCrafting[slotItem.id] && (
                              <Text size='xs' c='dimmed'>
                                ML {essenceCrafting[slotItem.id].minimumLevel}
                              </Text>
                            )}
                            {destination.augments.length ? (
                              <SuggestedAugments augments={destination.augments} />
                            ) : (
                              <FocusMatch matches={destination.matches} />
                            )}
                          </Stack>
                        )
                      })}
                  </fieldset>
                  {!slotSpecificDetails && (
                    <CandidateEquipmentDetails
                      item={item}
                      material={essence?.material}
                      sockets={effectiveAugmentSlots[item.id] ?? item.source.augments ?? []}
                      setSources={setSources}
                    />
                  )}
                  <div id={sheetId} hidden={collapsed}>
                    {!collapsed && (
                      <CandidateEnchantments
                        item={item}
                        comparison={comparison}
                        otherDestination={hasDestinations ? destinations[1]?.candidate.item : undefined}
                        exact={exactEffect}
                        query={effectQuery}
                        bonusType={bonusType}
                      />
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          {!ranking && rows.length === 0 && (
            <Text c='dimmed'>
              {season
                ? 'No matching gear has this seasonal enchantment in your imported Trove inventory.'
                : emptyCatalogMessage(filterSlot, equipment['Main Hand'])}
            </Text>
          )}
          {visibleCount < rows.length && (
            <Button
              variant='subtle'
              onClick={() => {
                setVisibleCount((current) => current + pageSize)
              }}
            >
              Show {String(Math.min(pageSize, rows.length - visibleCount))} more
            </Button>
          )}
        </>
      )}
    </Stack>
  )
}

function resolveEquipmentSlots(owners: readonly GearOwner[], requestedSlot: GearPlannerSlot) {
  const slot = owners.includes(slotOwner(requestedSlot)) ? requestedSlot : 'Eyes'
  const owner = slotOwner(slot)
  const slots: readonly GearPlannerSlot[] = owner === 'Character' ? characterSlotLayout : ownerSlots[owner]
  return { slot, owner, slots }
}

function gearDetailTitle(
  showingPaths: boolean,
  finding: boolean,
  owner: string,
  browsing: boolean,
  slot: GearPlannerSlot
) {
  if (showingPaths) return 'Upgrade paths'
  if (finding) return owner === 'Character' ? 'Find gear across slots' : 'Find gear for ' + owner
  return browsing ? `Select item for ${slot}` : slot
}

const GearPlannerWorkspace = () => {
  const loadGearCatalog = useGearCatalog()
  const loadEssenceCatalog = useEssenceCraftingCatalog()
  const [dataState, setDataState] = useState<DataState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const history = usePlannerHistory(createDefaultGearPlannerState, 'gear-planner')
  const { current: plannerState, edit: editPlanner, reset: resetPlanner } = history
  usePlannerShortcuts({
    undo: history.canUndo ? history.undo : undefined,
    redo: history.canRedo ? history.redo : undefined
  })
  const [requestedSlot, setRequestedSlot] = useState<GearPlannerSlot>('Eyes')
  const [mode, setMode] = useState<'equipped' | 'replace' | 'find' | 'paths' | { filigreeSlot: number }>('equipped')
  const [pathSearch, setPathSearch] = useState<{
    request: PathRequest | RegearRequest
    setup: GearPlannerSetup
    owner: string
    revision: number
  } | null>(null)
  const [findRequest, setFindRequest] = useState<{ revision: number; target?: GearFindTarget }>({ revision: 0 })
  const [returnSlot, setReturnSlot] = useState<GearPlannerSlot | null>(null)
  const finding = mode === 'find'
  const replacing = mode === 'replace'
  const [showConflicts, setShowConflicts] = useState(false)
  const [hideFilledSlots, setHideFilledSlots] = useState(false)
  const [view, setView] = useSlotView('gear-planner')
  const [detailOnMobile, setDetailOnMobile] = useState(false)
  const slotListRef = useRef<HTMLElement>(null)
  const detailHeadingRef = useRef<HTMLHeadingElement>(null)
  const selectSlot = (next: GearPlannerSlot) => {
    setReturnSlot(null)
    setRequestedSlot(next)
    setMode('equipped')
    setDetailOnMobile(true)
    requestAnimationFrame(() => detailHeadingRef.current?.focus({ preventScroll: true }))
  }
  const backToEquipment = () => {
    setReturnSlot(null)
    setDetailOnMobile(false)
    setMode('equipped')
    requestAnimationFrame(() => slotListRef.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus())
  }
  const sessionSave = useRef<ReturnType<typeof gearPlannerSessionSave>>(undefined)
  const [persistenceEnabled, setPersistenceEnabled] = useState(false)
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [upgradeSlot, setUpgradeSlot] = useState<GearPlannerSlot | null>(null)
  const [compareOpen, setCompareOpen] = useState(false)
  const [setupAction, setSetupAction] = useState<'Clear' | 'Delete' | null>(null)
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error'
    message: string
    issues?: readonly GearPlannerRestoreIssue[]
  } | null>(null)
  const activeSetup = activeGearPlannerSetup(plannerState)
  const {
    equipment,
    slottedAugments,
    slottedCurses,
    slottedFiligrees,
    unlockedFiligreeSlots,
    essenceCrafting,
    reforging
  } = activeSetup
  const owners = useMemo(() => enabledOwners(activeSetup.character.classes), [activeSetup.character.classes])
  const equippedFiligrees = useMemo(
    () =>
      collectSelectedGearPlannerFiligrees(equipment, slottedFiligrees).filter(({ item }) =>
        owners.includes(slotOwner(item.slot))
      ),
    [equipment, slottedFiligrees, owners]
  )
  const { slot, owner, slots } = resolveEquipmentSlots(owners, requestedSlot)
  const showingPaths = mode === 'paths' && pathSearch?.setup === activeSetup && pathSearch.owner === owner
  const [collapsedItems, setCollapsedItems] = useState<ReadonlySet<string>>(new Set())
  const itemKey = (item: GearPlannerItem) => JSON.stringify([activeSetup.id, item.id])
  const equippedKeys = slots.flatMap((name) => (equipment[name] ? [itemKey(equipment[name])] : []))
  const allCollapsed = equippedKeys.length > 0 && equippedKeys.every((key) => collapsedItems.has(key))
  function setDetailsCollapsed(keys: string[], collapsed: boolean) {
    setCollapsedItems((current) => {
      const next = new Set(current)
      for (const key of keys) {
        if (collapsed) next.add(key)
        else next.delete(key)
      }
      return next
    })
  }
  const selectedItem = equipment[slot]
  const browsing = !selectedItem || replacing || finding
  const filigreeDefinitions = dataState.status === 'ready' ? dataState.data.filigreeSetDefinitionByName : undefined
  const effectiveAugmentSlots = useMemo(
    () =>
      dataState.status === 'ready'
        ? getEffectiveGearPlannerAugmentSlotsByItem(equipment, reforging, dataState.data.reforging)
        : {},
    [dataState, equipment, reforging]
  )
  const allEffects = useMemo(
    () =>
      collectEquippedEffects(equipment, slottedAugments, slottedFiligrees, slottedCurses, {
        essenceData: dataState.status === 'ready' ? dataState.essenceData : undefined,
        essenceCrafting,
        reforgingData: dataState.status === 'ready' ? dataState.data.reforging : undefined,
        reforging
      }),
    [dataState, equipment, essenceCrafting, reforging, slottedAugments, slottedCurses, slottedFiligrees]
  )
  const ownerSets = useMemo(
    () =>
      Object.fromEntries(
        owners.map((currentOwner) => {
          const loadout = createEmptyGearPlannerEquipment()
          for (const key of ownerSlots[currentOwner]) loadout[key] = equipment[key]
          return [
            currentOwner,
            resolveGearPlannerSetState(
              dataState.status === 'ready'
                ? equipmentWithReforgedSets(loadout, reforging, dataState.data.reforging)
                : loadout,
              slottedAugments,
              dataState.status === 'ready' ? dataState.data.standardSets : undefined,
              slottedFiligrees,
              filigreeDefinitions,
              effectiveAugmentSlots
            )
          ] as const
        })
      ),
    [
      owners,
      equipment,
      reforging,
      slottedAugments,
      dataState,
      slottedFiligrees,
      filigreeDefinitions,
      effectiveAugmentSlots
    ]
  )
  const revision = dataState.status === 'ready' ? dataState.data.revision : undefined
  const buildReport = useBuildRevision(revision, activeSetup, allEffects, ownerSets)
  const setState = ownerSets[owner]
  const baseEffects = useMemo(
    () => allEffects.filter((effect) => effect.slot && slotOwner(effect.slot) === owner),
    [allEffects, owner]
  )
  const effects = useMemo(() => [...baseEffects, ...collectActiveSetEffectSources(setState)], [baseEffects, setState])
  const conflictSources = useMemo(() => conflictEligibleEffectSources(baseEffects), [baseEffects])
  const comparison = useMemo(() => createCandidateComparison(conflictSources), [conflictSources])
  const conflicts = useMemo(() => resolveEffectConflicts(conflictSources), [conflictSources])
  const summary = useMemo(
    () => aggregateEffectSummary(combinedLoadoutEffects(effects, activeSetup.importedCharacter, equipment, owner)),
    [effects, activeSetup.importedCharacter, equipment, owner]
  )
  const weaponTypes = useMemo(
    () => (dataState.status === 'ready' ? catalogWeaponTypes(dataState.data) : []),
    [dataState]
  )
  const unavailableWeaponsOnly =
    activeSetup.character.weapons.length > 0 &&
    !activeSetup.character.weapons.some((type) => weaponTypes.includes(type))
  const trove = useTroveInventory()
  const inventory = inventoryForServer(trove.inventory, activeSetup.troveServer)
  const catalogItems = useMemo(
    () =>
      dataState.status === 'ready'
        ? prepareGearPlannerCandidates(
            slots
              .flatMap((s) => [
                ...getEssenceCraftedGearPlannerItems(s, activeSetup.minimumLevel).filter(
                  (item) => !unavailableWeaponsOnly || item.essenceCrafting?.itemCategoryId !== 'weapon'
                ),
                ...dataState.data.itemsBySlot[s]
              ])
              .filter((item) => characterAllowsItem(activeSetup.character, item, essenceCrafting[item.id]?.material)),
            dataState.data,
            dataState.essenceData,
            inventory
          )
        : [],
    [dataState, slots, activeSetup.minimumLevel, activeSetup.character, essenceCrafting, unavailableWeaponsOnly, inventory]
  )
  function findGear(target?: GearFindTarget) {
    if (returnSlot && !target) {
      if (slotOwner(returnSlot) !== owner) setRequestedSlot(returnSlot)
    } else {
      setFindRequest((current) => ({ revision: current.revision + 1, target }))
    }
    setReturnSlot(null)
    setMode('find')
    setDetailOnMobile(true)
    requestAnimationFrame(() => detailHeadingRef.current?.focus({ preventScroll: true }))
  }
  const openSet = (name: string) => {
    findGear({ kind: 'item', name })
  }
  function updateLevels(update: Partial<LevelRange>) {
    applySetupState('Changed the gear level range', (current) =>
      updateGearPlannerSetupLevels(current, activeSetup.id, update)
    )
  }

  const openSetup = (id: string) => {
    setReturnSlot(null)
    setMode('equipped')
    editPlanner((current) => selectGearPlannerSetup(current, id))
    setPersistenceEnabled(true)
  }

  const tools: readonly WorkspaceTool[] = [
    ...(dataState.status === 'ready'
      ? [
          {
            id: 'character',
            label: 'Character setup',
            icon: <IconUserCog stroke={2} />,
            content: (
              <CharacterSetupTool
                buildImport={
                  <CharacterImportPanel
                    key={activeSetup.id}
                    snapshot={activeSetup.importedCharacter}
                    aliases={dataState.data.enchantmentAliases}
                    onChange={(snapshot) => {
                      applySetupState(snapshot ? 'Imported character build' : 'Removed character build', (current) =>
                        setImportedCharacter(current, activeSetup.id, snapshot)
                      )
                    }}
                  />
                }
                focusEditor={
                  <FocusStatEditor
                    data={dataState.data}
                    owner={owner}
                    effects={effects}
                    names={activeSetup.character.focusStats ?? []}
                    onChange={(focusStats) => {
                      applySetupState('Updated Focus Stats', (current) =>
                        updateSetupCharacter(current, activeSetup.id, { ...activeSetup.character, focusStats })
                      )
                    }}
                  />
                }
                levels={activeSetup}
                updateLevels={updateLevels}
                weaponTypes={weaponTypes}
                settings={activeSetup.character}
                onChange={(character) => {
                  applySetupState('Updated character settings', (current) =>
                    updateSetupCharacter(current, activeSetup.id, character)
                  )
                }}
              />
            )
          }
        ]
      : []),
    {
      id: 'enchantments',
      label: 'Enchantments',
      icon: <IconListDetails stroke={2} />,
      renderContent: (revealWorkspace) => (
        <EnchantmentsTool
          summary={summary}
          character={owner === 'Character' ? activeSetup.importedCharacter : undefined}
          candidates={catalogItems}
          minimumLevel={activeSetup.minimumLevel}
          maximumLevel={activeSetup.maximumLevel}
          onFind={(target) => {
            revealWorkspace()
            findGear(target)
          }}
        />
      )
    },
    {
      id: 'set-bonuses',
      label: 'Set Bonuses',
      icon: <IconLayersLinked stroke={2} />,
      renderContent: (revealWorkspace) => (
        <SetBonusesTool
          setState={setState}
          onFind={(target) => {
            revealWorkspace()
            findGear(target)
          }}
        />
      )
    },
    ...(dataState.status === 'ready'
      ? [
          {
            id: 'augments',
            label: 'Augments',
            icon: <IconDiamond stroke={2} />,
            renderContent: (revealWorkspace: () => void) => (
              <AugmentsTool
                data={dataState.data}
                essenceData={dataState.essenceData}
                key={activeSetup.id}
                setup={activeSetup}
                augments={dataState.data.augments}
                enchantmentNames={dataState.data.augmentEnchantmentNames}
                slots={effectiveAugmentSlots}
                effects={allEffects}
                onChange={(socket, augment) => {
                  applySetupState(
                    augment
                      ? `Slotted ${augment.name} on ${socket.item.source.name}`
                      : `Removed an augment from ${socket.item.source.name}`,
                    (current) =>
                      setGearPlannerSetupAugment(
                        current,
                        socket.item.id,
                        socket.index,
                        augment,
                        dataState.data.reforging
                      )
                  )
                }}
                onExchange={(from, to) => {
                  applySetupState(
                    `Transferred augments between ${from.item.source.name} and ${to.item.source.name}`,
                    (current) => exchangeSetupAugments(current, activeSetup.id, from, to, dataState.data.reforging)
                  )
                }}
                openSet={(name) => {
                  revealWorkspace()
                  openSet(name)
                }}
              />
            )
          },
          {
            id: 'upgrade-paths',
            label: 'Upgrade paths',
            icon: <IconRoute stroke={2} />,
            renderContent: (revealWorkspace: () => void) => (
              <UpgradePathsTool
                effects={effects}
                key={activeSetup.id + owner}
                owner={owner}
                setup={activeSetup}
                data={dataState.data}
                sets={setState}
                initial={
                  pathSearch?.setup === activeSetup && pathSearch.owner === owner ? pathSearch.request : undefined
                }
                onFind={(request) => {
                  setPathSearch((current) => ({
                    request,
                    setup: activeSetup,
                    owner,
                    revision: (current?.revision ?? 0) + 1
                  }))
                  setReturnSlot(null)
                  setMode('paths')
                  setDetailOnMobile(true)
                  revealWorkspace()
                  requestAnimationFrame(() => detailHeadingRef.current?.focus({ preventScroll: true }))
                }}
              />
            )
          },
          {
            id: 'level-milestones',
            label: 'Level milestones',
            icon: <IconFlag stroke={2} />,
            renderContent: (revealWorkspace: () => void) => (
              <LevelMilestonesTool
                setups={plannerState.setups}
                activeSetup={activeSetup}
                data={dataState.data}
                essence={dataState.essenceData}
                onApply={(snapshot, level) => {
                  const description = 'Applied level ' + String(level) + ' gear snapshot'
                  applyGearUpgrade({
                    ...snapshot,
                    id: activeSetup.id,
                    name: activeSetup.name,
                    character: activeSetup.character,
                    importedCharacter: activeSetup.importedCharacter,
                    troveServer: activeSetup.troveServer,
                    minimumLevel: activeSetup.minimumLevel,
                    maximumLevel: activeSetup.maximumLevel
                  }, description)
                  setFeedback({ kind: 'success', message: description })
                  revealWorkspace()
                  backToEquipment()
                }}
              />
            )
          },
          {
            id: 'farming',
            label: 'Farming list',
            icon: <IconMapPin stroke={2} />,
            content: (
              <FarmingTool
                key={activeSetup.id}
                setup={activeSetup}
                essence={dataState.essenceData}
                reforging={dataState.data.reforging}
              />
            )
          },
          {
            id: 'history',
            label: 'History',
            icon: <IconHistory stroke={2} />,
            content: <PlannerHistoryTool entries={history.entries} />
          },
          {
            id: 'build-data-changes',
            label: 'Build data changes',
            icon: <IconArrowsDiff stroke={2} />,
            content: (
              <Stack p='md'>
                <BuildDataChangesTool
                  key={activeSetup.id}
                  revision={revision}
                  report={buildReport}
                  hasGear={Object.values(equipment).some(Boolean)}
                />
              </Stack>
            )
          },
          {
            id: 'sharing',
            label: 'Sharing',
            icon: <IconShare stroke={2} />,
            content: (
              <SharingTool
                state={plannerState}
                backup={() => sessionSave.current?.backup(plannerState) ?? createGearPlannerExport(plannerState)}
                effects={allEffects}
                ownerSets={ownerSets}
                data={dataState.data}
                essenceData={dataState.essenceData}
                reviewReplacement={() => {
                  if (!sessionSave.current) throw new Error('Gear Planner is still loading.')
                  return sessionSave.current.reviewReplacement(plannerState)
                }}
                onRestore={async (state, review) => {
                  if (!sessionSave.current) throw new Error('Gear Planner is still loading.')
                  const current = serializeGearPlannerState(plannerState)
                  const reviewed = review.snapshot
                  const changed = reviewed.activeSetupId !== current.activeSetupId ||
                    JSON.stringify(reviewed.setups) !== JSON.stringify(current.setups)
                  const previous = changed
                    ? restorePersistedGearPlannerState(reviewed, dataState.data, dataState.essenceData).state
                    : plannerState
                  const restored = await sessionSave.current.replace(state, review)
                  if (changed) resetPlanner(previous)
                  setReturnSlot(null)
                  editPlanner(() => restored, 'Restored a Gear Planner backup')
                  setMode('equipped')
                  setDetailOnMobile(false)
                  setRequestedSlot(
                    characterSlotLayout.find((s) => activeGearPlannerSetup(restored).equipment[s]) ?? 'Eyes'
                  )
                  setPersistenceEnabled(true)
                  setFeedback({ kind: 'success', message: 'Backup restored.' })
                }}
              />
            )
          }
        ]
      : [])
  ]

  useEffect(() => {
    if (import.meta.env.DEV && setState.unresolvedDefinitionNames.length > 0) {
      console.warn(
        `Gear Planner set memberships without standard definitions: ${setState.unresolvedDefinitionNames.join(', ')}`
      )
    }
  }, [setState.unresolvedDefinitionNames])

  useEffect(() => {
    if (dataState.status !== 'ready' || !import.meta.env.DEV) return
    for (const item of Object.values(equipment)) {
      if (!item) continue
      const selected = reforging[item.id]
      const hasActiveToggle = gearPlannerReforgingStages.some(
        (stage) =>
          selected?.[stage]?.kind === 'active' &&
          gearPlannerReforgingRecipeForStage(item, stage, dataState.data.reforging)?.kind === 'toggle'
      )
      if (hasActiveToggle && !getGearPlannerEffectiveReforgingTier(item, selected, dataState.data.reforging)) {
        console.warn(`Gear Planner reforging tier unavailable for ${item.source.name}`)
      }
    }
  }, [dataState, equipment, reforging])

  useEffect(() => {
    let active = true
    Promise.all([loadGearCatalog(), loadEssenceCatalog()])
      .then(([data, essenceData]) => {
        if (!active) return
        const restored = loadGearPlannerState(data, essenceData)
        if (import.meta.env.DEV && restored.issues.length > 0) {
          console.warn('Gear Planner persistence restore issues:', restored.issues)
        }
        setRequestedSlot(characterSlotLayout.find((s) => activeGearPlannerSetup(restored.state).equipment[s]) ?? 'Eyes')
        resetPlanner(restored.state)
        sessionSave.current = gearPlannerSessionSave(restored.state, restored.legacySaveImported === true)
        setPersistenceEnabled(false)
        if (restored.issues.length && !restored.carryover) {
          setFeedback({
            kind: 'error',
            message: 'Some saved selections could not be restored from the current catalog.',
            issues: restored.issues
          })
        }
        if (restored.carryover) {
          setFeedback({ ...restored.carryover, issues: restored.issues })
        }
        setDataState({ status: 'ready', data, essenceData })
      })
      .catch((cause: unknown) => {
        if (active) setDataState({ status: 'error', cause })
      })
    return () => {
      active = false
    }
  }, [attempt, loadGearCatalog, loadEssenceCatalog, resetPlanner])

  const openSharedSetup = useEffectEvent(() => {
    if (dataState.status !== 'ready') return
    const url = new URL(window.location.href)
    const fragment = new URLSearchParams(url.hash.slice(1))
    const shared = fragment.get('gp') ?? url.searchParams.get('gp')
    if (shared === null) return
    try {
      const imported = openGearPlannerLink(shared, plannerState, dataState.data, dataState.essenceData)
      setReturnSlot(null)
      editPlanner(() => imported.state, 'Opened shared setup ' + activeGearPlannerSetup(imported.state).name)
      setPersistenceEnabled(true)
      setRequestedSlot(characterSlotLayout.find((s) => activeGearPlannerSetup(imported.state).equipment[s]) ?? 'Eyes')
      setMode('equipped')
      setDetailOnMobile(false)
      url.searchParams.delete('gp')
      if (fragment.has('gp')) {
        fragment.delete('gp')
        url.hash = fragment.toString()
      }
      window.history.replaceState(window.history.state, '', url)
      setFeedback({ kind: 'success', message: 'Shared setup added.', issues: imported.issues })
    } catch {
      setFeedback({
        kind: 'error',
        message: 'This Gear Planner link is invalid or unsupported. Your saved setups were kept.'
      })
    }
  })

  useEffect(() => {
    if (dataState.status !== 'ready') return
    openSharedSetup()
    const openLink = () => {
      openSharedSetup()
    }
    window.addEventListener('hashchange', openLink)
    return () => {
      window.removeEventListener('hashchange', openLink)
    }
  }, [dataState.status])

  const { pendingEquipped, clearPendingEquipped } = trove

  const matchingServer = inventory === trove.inventory
  const setupTrove = useMemo(
    () => matchingServer ? trove : { ...trove, inventory, ownedOnly: false, importedAt: undefined },
    [matchingServer, trove, inventory]
  )
  const appliedTroveRows = useRef<readonly TroveEquippedItem[] | null>(null)
  const [troveReport, setTroveReport] = useState<EquippedImportReport | null>(null)
  const confirmTroveLoadouts = (selected: readonly TroveEquippedItem[], batch: readonly TroveEquippedItem[]) => {
    if (dataState.status !== 'ready') return
    const { loadouts, issues, inferred } = resolveTroveLoadouts(selected, dataState.data)
    const drafts = loadouts.map((loadout) => ({ ...loadout, id: createGearPlannerSetupId() }))
    if (addTroveLoadouts(plannerState, drafts) !== plannerState) {
      appliedTroveRows.current = batch
      editPlanner((current) => addTroveLoadouts(current, drafts), 'Imported equipped gear from Trove')
      setPersistenceEnabled(true)
    } else {
      clearPendingEquipped(batch)
    }
    if (loadouts.length) {
      setRequestedSlot(characterSlotLayout.find((position) => loadouts[0].equipment[position]) ?? 'Eyes')
      setReturnSlot(null)
      setMode('equipped')
      setDetailOnMobile(false)
    }
    setTroveReport({ characters: loadouts.length, issues, inferred })
  }

  const autosave = usePlannerAutosave(
    dataState.status === 'ready' && persistenceEnabled ? plannerState : null,
    async (state) => {
      let saved = false
      try {
        saved = !!(await sessionSave.current?.save(state)) && (await history.saveEntries())
      } catch (error) {
        setFeedback({ kind: 'error', message: error instanceof Error ? error.message : 'Could not save setup.' })
      }
      if (saved && appliedTroveRows.current) {
        clearPendingEquipped(appliedTroveRows.current)
        appliedTroveRows.current = null
      }
      return saved
    }
  )

  useEffect(() => {
    setRenameOpen(false)
    setRenameValue(activeSetup.name)
  }, [activeSetup.id, activeSetup.name])

  const retry = () => {
    setDataState({ status: 'loading' })
    setAttempt((current) => current + 1)
  }

  const equip = (targetSlot: GearPlannerSlot, item: GearPlannerItem | null, augments?: readonly AugmentSelection[]) => {
    if (dataState.status !== 'ready') return
    if (finding) setReturnSlot(slot)
    setRequestedSlot(targetSlot)
    const description = item ? `Equipped ${item.source.name} in ${targetSlot}` : `Unequipped ${targetSlot}`
    applySetupState(augments?.length ? description + ' with suggested augments' : description, (current) => {
      const next = equipGearPlannerSetupItem(current, targetSlot, item, dataState.essenceData)
      if (!item || !augments?.length) return next
      const setup = activeGearPlannerSetup(next)
      const augmented = applyRecommendedAugments(setup, item, dataState.data.reforging, augments)
      return setup === augmented
        ? next
        : {
            ...next,
            setups: next.setups.map((entry) => (entry.id === setup.id ? augmented : entry))
          }
    })

    setMode('equipped')
    setPersistenceEnabled(true)
    if (view === 'grid' && !finding) {
      setDetailOnMobile(false)
      requestAnimationFrame(() =>
        slotListRef.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus({ preventScroll: true })
      )
      return
    }
    requestAnimationFrame(() => detailHeadingRef.current?.focus({ preventScroll: true }))
  }

  const applySetupState = (
    description: string,
    transition: (state: GearPlannerSetupsState) => GearPlannerSetupsState
  ) => {
    editPlanner(transition, description + ' · ' + activeSetup.name)
    setPersistenceEnabled(true)
  }

  const applyGearUpgrade = (draft: GearPlannerSetup, description: string) => {
    applySetupState(description, (current) => {
      if (activeGearPlannerSetup(current) !== activeSetup) return current
      return { ...current, setups: current.setups.map((setup) => (setup === activeSetup ? draft : setup)) }
    })
  }

  const saveGearUpgrade = (draft: GearPlannerSetup, description: string, message: string) => {
    const id = createGearPlannerSetupId()
    applySetupState(description, (current) => {
      if (activeGearPlannerSetup(current) !== activeSetup) return current
      const name = nextSetupName(current.setups, draft.name)
      return { ...current, setups: [...current.setups, { ...draft, id, name }], activeSetupId: id }
    })
    setMode('equipped')
    setFeedback({ kind: 'success', message })
  }

  const duplicateSetup = () => {
    const id = createGearPlannerSetupId()
    applySetupState('Duplicated setup', (current) => duplicateGearPlannerSetup(current, id))
    setCompareOpen(false)
    setReturnSlot(null)
    setMode('equipped')
  }

  const renderBrowser = (isFinder: boolean) =>
    dataState.status === 'ready' && (
      <ItemBrowser
        memberships={setState.memberships}
        openSet={openSet}
        equippedFiligrees={equippedFiligrees}
        openFiligree={({ item, slotIndex }) => {
          if (isFinder) setReturnSlot(slot)
          setDetailsCollapsed([itemKey(item)], false)
          setRequestedSlot(item.slot)
          setDetailOnMobile(true)
          setMode({ filigreeSlot: slotIndex })
        }}

        target={isFinder ? findRequest.target : undefined}
        effectiveAugmentSlots={effectiveAugmentSlots}
        essenceCrafting={essenceCrafting}
        missingWeaponFilters={unavailableWeaponsOnly && owner === 'Character' ? activeSetup.character.weapons : []}
        catalogItems={catalogItems}
        setup={activeSetup}
        recommendationEffects={baseEffects}
        slots={slots}
        finding={isFinder}
        showConflicts={showConflicts}
        onShowConflicts={setShowConflicts}
        hideFilledSlots={hideFilledSlots}
        onHideFilledSlots={setHideFilledSlots}
        comparison={comparison}
        slot={slot}
        data={dataState.data}
        equipment={equipment}
        minimumLevel={activeSetup.minimumLevel}
        maximumLevel={activeSetup.maximumLevel}
        equip={equip}
        updateLevels={updateLevels}
        onEquipmentRejected={(message) => {
          setFeedback({ kind: 'error', message })
        }}
      />
    )

  function renderDetailsCaret(item: GearPlannerItem) {
    const key = itemKey(item)
    const collapsed = collapsedItems.has(key)
    const label = collapsed ? 'Expand details' : 'Collapse details'
    return (
      <ActionIcon
        variant='subtle'
        size='sm'
        aria-label={label}
        title={label}
        aria-expanded={!collapsed}
        aria-controls={'gear-item-details-' + item.slot.replaceAll(' ', '-')}
        onClick={() => {
          setDetailsCollapsed([key], !collapsed)
        }}
      >
        {collapsed ? <IconChevronRight size={16} aria-hidden /> : <IconChevronDown size={16} aria-hidden />}
      </ActionIcon>
    )
  }

  const renderEquipmentEditor = (cardSlot: GearPlannerSlot, cardItem: GearPlannerItem, inline: boolean) =>
    dataState.status === 'ready' && (
      <EquipmentEditor
        findSlotUpgrades={() => {
          setUpgradeSlot(cardSlot)
        }}
        setup={activeSetup}
        inline={inline}
        openSet={openSet}
        sets={setState.memberships
          .filter((membership) => membership.category === 'equipped-item' && membership.itemId === cardItem.id)
          .map((membership) => membership.setName)}
        initialFiligreeSlot={!inline && typeof mode === 'object' ? mode.filigreeSlot : undefined}
        onFiligreeClose={() => {
          setMode('equipped')
        }}
        key={cardSlot}
        slot={cardSlot}
        item={cardItem}
        collapsed={collapsedItems.has(itemKey(cardItem))}
        data={dataState.data}
        essenceData={dataState.essenceData}
        effects={effects.filter(
          (effect) =>
            effect.slot === cardSlot &&
            (effect.category === 'augment' ||
              effect.category === 'filigree' ||
              effect.category === 'crafting' ||
              effect.category === 'equipped-item' ||
              effect.category === 'reforging-tier' ||
              effect.category === 'reforging-choice' ||
              effect.category === 'essence')
        )}
        conflictSources={conflictSources}
        conflicts={conflicts}
        slottedAugments={slottedAugments}
        slottedCurses={slottedCurses}
        slottedFiligrees={slottedFiligrees}
        unlockedFiligreeSlots={unlockedFiligreeSlots}
        essenceCrafting={essenceCrafting}
        reforging={reforging}
        effectiveAugmentSlots={effectiveAugmentSlots}
        openBrowser={() => {
          selectSlot(cardSlot)
          setMode('replace')
        }}
        replaceItem={(replacement) => {
          equip(cardSlot, replacement)
        }}
        clearSlot={(currentSlot) => {
          equip(currentSlot, null)
        }}
        setAugment={(itemId, slotIndex, augment) => {
          applySetupState(
            augment
              ? `Slotted ${augment.name} on ${cardItem.source.name}`
              : `Removed an augment from ${cardItem.source.name}`,
            (current) => setGearPlannerSetupAugment(current, itemId, slotIndex, augment, dataState.data.reforging)
          )
        }}
        setCraft={(itemId, system, choiceId) => {
          applySetupState(`Changed ${system.replaceAll('-', ' ')} crafting on ${cardItem.source.name}`, (current) =>
            setGearPlannerSetupCraft(current, cardSlot, itemId, system, choiceId, dataState.data.crafting)
          )
        }}
        setCurse={(itemId, curseId) => {
          applySetupState(
            curseId
              ? `Applied ${dataState.data.curses.find(({ id }) => id === curseId)?.name ?? 'a curse'} to ${cardItem.source.name}`
              : `Cleared the curse on ${cardItem.source.name}`,
            (current) => setGearPlannerSetupCurse(current, itemId, curseId, dataState.data.curses)
          )
        }}
        setFiligree={(itemId, slotIndex, filigree) => {
          applySetupState(
            filigree
              ? `Slotted ${filigree.name} on ${cardItem.source.name}`
              : `Removed a filigree from ${cardItem.source.name}`,
            (current) => setGearPlannerSetupFiligree(current, itemId, slotIndex, filigree)
          )
        }}
        setUnlockedFiligreeSlots={(itemId, count) => {
          applySetupState(`Set ${cardItem.source.name} to ${count.toString()} unlocked filigree slots`, (current) =>
            setGearPlannerSetupUnlockedFiligreeSlots(current, itemId, count)
          )
        }}
        setEssenceConfiguration={(itemId, update) => {
          applySetupState(`Changed Essence Crafting on ${cardItem.source.name}`, (current) =>
            setGearPlannerSetupEssenceCraftingConfiguration(current, itemId, update, dataState.essenceData)
          )
        }}
        setReforging={(itemId, stage, update) => {
          applySetupState(`Changed ${stage.replaceAll('-', ' ')} on ${cardItem.source.name}`, (current) =>
            setGearPlannerSetupReforgingState(current, itemId, stage, update, dataState.data.reforging)
          )
        }}
      />
    )

  return (
    <TroveContext.Provider value={setupTrove}>
    <WorkspaceLayout tools={tools} scrollMain={false} toolPanelWidth='27.8rem'>
      <Stack className={classes.planner} gap='sm' p={{ base: 'xs', sm: 'md' }}>
        {!matchingServer && <Text size='sm'>Import Trove for {activeSetup.troveServer} to check ownership for this setup.</Text>}
        <Group className={`${workspace.banner} ${classes.masthead}`} justify='space-between'>
          <Group gap='sm' wrap='nowrap'>
            <span className={`${workspace.crest} ${classes.crest}`}>
              <IconSwords size={23} stroke={1.6} aria-hidden />
            </span>
            <Stack gap={0}>
              <Title order={1} size='h2'>DDO Gear Planner</Title>
              <Text size='sm' c='dimmed'>Plan equipment, augments, and filigrees for your DDO gear set.</Text>
            </Stack>
            <GearPlannerGuide ready={dataState.status === 'ready'} skipInitialTutorial={pendingEquipped.length > 0} />
          </Group>
          {dataState.status === 'ready' && (
            <Group gap='xs'>
              <Button
                size='xs'
                variant='light'
                leftSection={<IconSearch size={16} />}
                onClick={() => {
                  findGear()
                }}
              >
                Find gear
              </Button>
              <TroveImport onEquipped={confirmTroveLoadouts} />
            </Group>
          )}
        </Group>

        {autosave.saveFailed && <PlannerSaveWarning retry={autosave.retrySave} />}
        {troveReport && (
          <Alert
            color={troveReport.characters ? 'teal' : 'yellow'}
            withCloseButton
            onClose={() => {
              setTroveReport(null)
            }}
          >
            <TroveEquippedFeedback report={troveReport} />
          </Alert>
        )}

        {dataState.status === 'loading' && (
          <Center mih={160} role='status' aria-live='polite'>
            <Stack align='center' gap='xs'>
              <Loader size='sm' />
              <Text c='dimmed' size='sm'>
                Loading Gear Planner data…
              </Text>
            </Stack>
          </Center>
        )}

        {dataState.status === 'error' && (
          <Alert
            color='red'
            title={
              dataState.cause instanceof InvalidGearPlannerDataError ||
              dataState.cause instanceof InvalidEssenceCraftingDataError
                ? 'Gear Planner data is invalid'
                : 'Gear Planner data is unavailable'
            }
          >
            <Stack gap='sm' align='flex-start'>
              <Text size='sm'>Gear Planner data could not be loaded. Try again.</Text>
              {import.meta.env.DEV && dataState.cause instanceof Error && (
                <Text component='code' size='xs' style={{ overflowWrap: 'anywhere' }}>
                  {dataState.cause.message}
                </Text>
              )}
              <Button size='sm' variant='light' onClick={retry}>
                Retry
              </Button>
            </Stack>
          </Alert>
        )}

        {dataState.status === 'ready' && (
          <Paper component='section' aria-label='Gear Planner workspace' withBorder className={classes.workspace}>
            <div className={classes.toolbar}>
              <Tabs
                value={activeSetup.id}
                onChange={(id) => {
                  if (id) openSetup(id)
                }}
              >
                <Tabs.List>
                  {plannerState.setups.map((setup) => (
                    <Tabs.Tab key={setup.id} value={setup.id}>
                      {setup.name}
                    </Tabs.Tab>
                  ))}
                </Tabs.List>
              </Tabs>
              <Group className={classes.setupActions} gap='xs'>
                <Button
                  size='xs'
                  variant='light'
                  leftSection={<IconColumns2 size={15} />}
                  onClick={() => {
                    setCompareOpen(true)
                  }}
                >
                  Compare
                </Button>
                <Tooltip label='Add setup'>
                  <ActionIcon
                    size='var(--setup-action-size)'
                    aria-label='Add setup'
                    variant='light'
                    onClick={() => {
                      setReturnSlot(null)
                      setMode('equipped')
                      const id = createGearPlannerSetupId()
                      applySetupState('Added a setup', (current) => addGearPlannerSetup(current, id))
                    }}
                  >
                    <IconPlus size={16} />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label='Rename active setup'>
                  <ActionIcon
                    size='var(--setup-action-size)'
                    aria-label='Rename active setup'
                    variant='light'
                    onClick={() => {
                      setRenameValue(activeSetup.name)
                      setRenameOpen(true)
                    }}
                  >
                    <IconPencil size={16} />
                  </ActionIcon>
                </Tooltip>
                <Menu position='bottom-end'>
                  <Menu.Target>
                    <Button size='xs' variant='default'>
                      Setup actions
                    </Button>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item leftSection={<IconCopy size={16} />} onClick={duplicateSetup}>
                      Duplicate setup
                    </Menu.Item>

                    <Menu.Item
                      leftSection={<IconX size={16} />}
                      onClick={() => {
                        setSetupAction('Clear')
                      }}
                    >
                      Clear setup…
                    </Menu.Item>
                    <Menu.Item
                      color='red'
                      leftSection={<IconTrash size={16} />}
                      disabled={plannerState.setups.length <= 1}
                      onClick={() => {
                        setSetupAction('Delete')
                      }}
                    >
                      Delete setup…
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
                <PlannerEditActions {...history} />
              </Group>
              <PlannerViewToolbar
                tools={tools}
                view={view}
                changeView={(next) => {
                  setView(next)
                  setDetailOnMobile(showingPaths && pathSearch.request.kind === 'Regear')
                }}
              />
            </div>
            {upgradeSlot && (
              <SlotUpgrades
                setup={activeSetup}
                slot={upgradeSlot}
                data={dataState.data}
                essence={dataState.essenceData}
                onClose={() => {
                  setUpgradeSlot(null)
                }}
                onEquip={(item, augments) => {
                  equip(upgradeSlot, item, augments)
                  setUpgradeSlot(null)
                }}
              />
            )}
            {compareOpen && (
              <LoadoutComparison
                setups={plannerState.setups}
                active={activeSetup}
                data={dataState.data}
                essence={dataState.essenceData}
                onClose={() => {
                  setCompareOpen(false)
                }}
                duplicate={duplicateSetup}
              />
            )}
            {renameOpen && (
              <Group gap='xs' wrap='nowrap'>
                <TextInput
                  aria-label='Setup name'
                  value={renameValue}
                  onChange={(event) => {
                    setRenameValue(event.currentTarget.value)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      if (!renameValue.trim()) {
                        setFeedback({ kind: 'error', message: 'Setup name cannot be blank.' })
                        return
                      }
                      applySetupState(`Renamed setup to ${renameValue.trim()}`, (current) =>
                        renameGearPlannerSetup(current, activeSetup.id, renameValue)
                      )
                      setRenameOpen(false)
                    }
                  }}
                  flex={1}
                />
                <Button
                  size='xs'
                  onClick={() => {
                    if (!renameValue.trim()) {
                      setFeedback({ kind: 'error', message: 'Setup name cannot be blank.' })
                      return
                    }
                    applySetupState(`Renamed setup to ${renameValue.trim()}`, (current) =>
                      renameGearPlannerSetup(current, activeSetup.id, renameValue)
                    )
                    setRenameOpen(false)
                  }}
                >
                  Save name
                </Button>
                <Button
                  size='xs'
                  variant='subtle'
                  onClick={() => {
                    setRenameOpen(false)
                  }}
                >
                  Cancel
                </Button>
              </Group>
            )}
            {feedback?.kind === 'success' && (
              <Notification icon={<IconCheck size={16} />} color='green' withCloseButton={false} role='status'>
                <Text size='sm'>{feedback.message}</Text>
                <ImportDetails issues={feedback.issues} />
              </Notification>
            )}
            {feedback?.kind === 'error' && (
              <Notification icon={<IconAlertTriangle size={16} />} color='red' withCloseButton={false} role='alert'>
                <Text size='sm'>{feedback.message}</Text>
                <ImportDetails issues={feedback.issues} />
              </Notification>
            )}

            <div
              className={classes.columns}
              data-grid={view === 'grid' || undefined}
              data-detail={detailOnMobile || undefined}
            >
              <nav className={classes.slots} ref={slotListRef} aria-label='Equipment slots'>
                {owners.length > 1 && (
                  <Select
                    mx='xs'
                    mt='xs'
                    label='Equipment for'
                    value={owner}
                    data={owners}
                    allowDeselect={false}
                    onChange={(value) => {
                      const target = owners.find((o) => o === value)
                      if (target) {
                        setReturnSlot(null)
                        setRequestedSlot(ownerSlots[target][0])
                        setMode('equipped')
                      }
                    }}
                  />
                )}
                <Group className={classes.paneHeading} justify='space-between'>
                  <Title order={2} size='h4'>
                    Equipment
                  </Title>
                  <Stack gap={3} align='flex-end'>
                    <Text size='xs' c='dimmed'>
                      {equippedKeys.length} / {slots.length} equipped
                    </Text>
                    <span className={classes.loadoutMeter} aria-hidden>
                      {slots.map((name) => (
                        <i key={name} data-filled={equipment[name] ? true : undefined} />
                      ))}
                    </span>
                  </Stack>
                </Group>
                {equippedKeys.length > 0 && (
                  <Button
                    variant='light'
                    size='compact-sm'
                    flex='none'
                    w='fit-content'
                    mx='sm'
                    my={4}
                    onClick={() => {
                      setDetailsCollapsed(equippedKeys, !allCollapsed)
                    }}
                  >
                    {allCollapsed ? 'Expand all' : 'Collapse all'}
                  </Button>
                )}
                <div className={classes.slotList}>
                  {(view !== 'grid' || !detailOnMobile) &&
                    slots.map((name) => {
                      const equipped = equipment[name]
                      const SlotIcon = slotIcons[name]
                      const oathViolation =
                        equipped &&
                        violatesDruidicOath(activeSetup.character, equipped, essenceCrafting[equipped.id]?.material)
                      if (view === 'grid')
                        return (
                          <article key={name} className={classes.gearCard} aria-label={name + ' equipment'}>
                            <div className={classes.gearCardHeading}>
                              {equipped && renderDetailsCaret(equipped)}
                              <UnstyledButton
                                className={classes.gearCardSelect}
                                aria-label={'Select ' + name}
                                data-testid={'gear-slot-' + name}
                                aria-current={slot === name || undefined}
                                onClick={() => {
                                  selectSlot(name)
                                  if (equipped) setMode('replace')
                                }}
                              >
                                <SlotIcon size={17} aria-hidden />
                                <strong>{name}</strong>
                                <IconSearch size={15} aria-hidden />
                              </UnstyledButton>
                            </div>
                            {equipped ? (
                              renderEquipmentEditor(name, equipped, true)
                            ) : (
                              <Button
                                variant='subtle'
                                className={classes.emptyCard}
                                aria-label={'Browse gear for ' + name}
                                onClick={() => {
                                  selectSlot(name)
                                }}
                              >
                                Select item
                              </Button>
                            )}
                          </article>
                        )
                      return (
                        <UnstyledButton
                          key={name}
                          type='button'
                          className={classes.slot}
                          aria-label={`Select ${name}`}
                          aria-current={slot === name ? true : undefined}
                          title={equipped?.source.name}
                          aria-description={
                            oathViolation
                              ? equipped.source.name + ' · Violates Druidic Oath'
                              : (equipped?.source.name ?? 'Empty')
                          }
                          aria-controls='gear-detail-panel'
                          data-testid={`gear-slot-${name}`}
                          onClick={() => {
                            selectSlot(name)
                          }}
                        >
                          <span className={classes.slotIcon} data-equipped={equipped ? true : undefined}>
                            <SlotIcon aria-hidden size={19} stroke={1.6} />
                          </span>
                          <Stack
                            gap={0}
                            miw={0}
                            flex={1}
                            className={
                              equipped && collapsedItems.has(itemKey(equipped)) ? classes.compactSlot : undefined
                            }
                          >
                            <Text fw={600} size='sm'>
                              {name}
                            </Text>
                            <Text size='xs' c='dimmed' truncate>
                              {equipped?.source.name ?? 'Empty'}
                            </Text>
                            {oathViolation && (
                              <Text size='xs' c='orange'>
                                Violates Druidic Oath
                              </Text>
                            )}
                          </Stack>
                          <IconChevronRight aria-hidden size={14} />
                        </UnstyledButton>
                      )
                    })}
                </div>
              </nav>
              {(view !== 'grid' || detailOnMobile) && (
                <section id='gear-detail-panel' className={classes.detail} aria-labelledby='gear-detail-title'>
                  <Group className={classes.paneHeading} wrap='nowrap'>
                    <ActionIcon
                      variant='subtle'
                      className={classes.back}
                      aria-label='Back to equipment'
                      onClick={backToEquipment}
                    >
                      <IconArrowLeft size={18} />
                    </ActionIcon>
                    <Title order={2} size='h4' id='gear-detail-title' ref={detailHeadingRef} tabIndex={-1}>
                      {gearDetailTitle(showingPaths, finding, owner, browsing, slot)}
                    </Title>
                    {!finding && !showingPaths && !browsing && selectedItem && renderDetailsCaret(selectedItem)}
                    {!finding && returnSlot && (
                      <Button
                        size='compact-sm'
                        variant='light'
                        ml='auto'
                        onClick={() => {
                          findGear()
                        }}
                      >
                        Back to results
                      </Button>
                    )}
                    {(showingPaths || finding || (replacing && selectedItem)) && (
                      <Button
                        size='compact-sm'
                        variant='subtle'
                        ml='auto'
                        onClick={() => {
                          setMode('equipped')
                        }}
                      >
                        Cancel
                      </Button>
                    )}
                  </Group>
                  {(finding || returnSlot !== null) && (
                    <div
                      key={activeSetup.id + '-find-' + String(findRequest.revision)}
                      className={classes.detailBody}
                      hidden={!finding}
                    >
                      {renderBrowser(true)}
                    </div>
                  )}
                  {showingPaths && (
                    <div className={classes.detailBody}>
                      {pathSearch.request.kind === 'Regear' ? (
                        <RegearResults
                          key={pathSearch.revision}
                          request={pathSearch.request}
                          setup={activeSetup}
                          owner={owner}
                          data={dataState.data}
                          essence={dataState.essenceData}
                          slots={slots}
                          view={view}
                          renderItemArt={(item) => <GearItemArt item={item} slot={item.slot} size={32} />}
                          onApply={(result) => {
                            applyGearUpgrade({
                              ...result.setup,
                              minimumLevel: activeSetup.minimumLevel,
                              maximumLevel: activeSetup.maximumLevel
                            }, 'Applied regear')
                            if (view === 'grid') backToEquipment()
                            else selectSlot(result.changed[0] ?? slot)
                            setFeedback({ kind: 'success', message: 'Regear applied to the current setup.' })
                          }}
                          onSave={(draft) => {
                            saveGearUpgrade(draft, 'Saved regear as a new setup', 'Regear saved as a new setup.')
                            if (view === 'grid') backToEquipment()
                          }}
                        />
                      ) : (
                        <UpgradeResults
                          key={pathSearch.revision}
                          request={pathSearch.request}
                          setup={activeSetup}
                          owner={owner}
                          data={dataState.data}
                          essence={dataState.essenceData}
                          onApply={(path) => {
                            applyGearUpgrade(path.setup, 'Applied upgrade path for ' + path.name)
                            selectSlot(path.slot)
                            setFeedback({ kind: 'success', message: 'Upgrade path applied to the current setup.' })
                          }}
                          onSave={(draft) => {
                            saveGearUpgrade(draft, 'Saved an upgrade path as a new setup', 'Upgrade path saved as a new setup.')
                          }}
                        />
                      )}
                    </div>
                  )}
                  {!finding && !showingPaths && (
                    <div
                      key={activeSetup.id + slot + String(browsing) + (typeof mode === 'object' ? 'equipped' : mode)}
                      className={classes.detailBody}
                    >
                      {!browsing && selectedItem
                        ? renderEquipmentEditor(slot, selectedItem, false)
                        : renderBrowser(false)}
                    </div>
                  )}
                </section>
              )}
            </div>
            <Modal
              opened={setupAction !== null}
              onClose={() => {
                setSetupAction(null)
              }}
              title={setupAction ? setupAction + ' setup?' : undefined}
              centered
            >
              <Stack gap='md'>
                <Text size='sm'>
                  <strong>{activeSetup.name}</strong> ·{' '}
                  {setupAction === 'Clear'
                    ? 'Remove all equipment, reset character settings and level filters, and clear this planner’s edit history? You cannot undo this reset.'
                    : 'Delete this setup? You can undo this while the planner is open.'}
                </Text>
                <Group justify='flex-end'>
                  <Button
                    variant='subtle'
                    data-autofocus
                    onClick={() => {
                      setSetupAction(null)
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    color='red'
                    onClick={() => {
                      setReturnSlot(null)
                      if (setupAction === 'Clear') {
                        history.clear((current) => clearGearPlannerSetup(current, activeSetup.id))
                        setPersistenceEnabled(true)
                        setFeedback({ kind: 'success', message: activeSetup.name + ' cleared.' })
                      } else if (setupAction === 'Delete') {
                        applySetupState('Deleted setup', (current) => deleteGearPlannerSetup(current, activeSetup.id))
                      }
                      setSetupAction(null)
                    }}
                  >
                    {setupAction} setup
                  </Button>
                </Group>
              </Stack>
            </Modal>
          </Paper>
        )}
      </Stack>
    </WorkspaceLayout>
    </TroveContext.Provider>
  )
}

export default GearPlannerWorkspace
