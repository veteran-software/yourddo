import ScopedAugmentDetails from '../../shared/augments/ScopedAugmentDetails'
import { createCraftingSelection } from '../../shared/layout/craftingSession'
import {
  Accordion,
  Alert,
  Anchor,
  Badge,
  Box,
  Button,
  Center,
  Container,
  Group,
  List,
  Loader,
  Modal,
  MultiSelect,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Title
} from '@mantine/core'
import { IconBone, IconFileInfo, IconListCheck, IconListDetails } from '@tabler/icons-react'
import { useEffect, useMemo, useState } from 'react'
import AugmentSelect from '../../shared/augments/AugmentSelect.tsx'
import { UnsupportedManifestSchemaError } from '../../shared/data/loadDataset.ts'
import EffectList from '../../shared/items/EffectList.tsx'
import ItemIcon from '../../shared/items/ItemIcon.tsx'
import WorkspaceHeader from '../../shared/layout/WorkspaceHeader'
import styles from '../../shared/layout/workspace.module.css'
import type { WorkspaceTool } from '../../shared/layout/WorkspaceLayout.tsx'
import WorkspaceLayout from '../../shared/layout/WorkspaceLayout.tsx'
import { ArtifactAbilityScoreNotice, ColorAugmentLevelNotice } from './components/BuildNotices.tsx'
import ItemSummary from './components/ItemSummary.tsx'
import { InvalidDinosaurBoneDataError, loadDinosaurBoneData } from './data.ts'
import type { DinosaurBoneAugment, DinosaurBoneData, ItemFamily, SelectedAugments } from './dinosaurBone.types'
import {
  adjustEffectForArtifact,
  calculateCumulativeIngredients,
  calculateFinishedItem,
  filterRecords,
  formatEffect,
  getAugmentEffectNames,
  getAvailableSlots,
  getCompatibleAugments,
  getEffectNames,
  familySources,
  getFamilyLabel,
  getFilterOptions,
  getItemsForFamily,
  getSelectedAugments,
  isColorSlot,
  itemFamilies
} from './logic.ts'
import CraftingBreakdownTool from './tools/CraftingBreakdownTool.tsx'
import FinishedItemTool from './tools/FinishedItemTool.tsx'
import IngredientsTool from './tools/IngredientsTool.tsx'

type DataState =
  { status: 'loading' } | { status: 'loaded'; data: DinosaurBoneData } | { status: 'error'; cause: unknown }

const initialFamily: ItemFamily = 'crafted-weapons'
const knownIssuesUrl =
  'https://github.com/veteran-software/yourddo/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22Dinosaur%20Bone%22'

const errorTitle = (cause: unknown) => {
  if (cause instanceof UnsupportedManifestSchemaError) return 'Unsupported data version'
  if (cause instanceof InvalidDinosaurBoneDataError) return 'Dinosaur Bone data is invalid'
  return 'Dinosaur Bone data is unavailable'
}

const useFamily = createCraftingSelection<ItemFamily>(() => initialFamily)
const useSelectedItemName = createCraftingSelection<string | null>(() => null)
const useItemFilters = createCraftingSelection<string[]>(() => [])
const useItemFilterMode = createCraftingSelection<'OR' | 'AND'>(() => 'AND')
const useSelectedAugments = createCraftingSelection<SelectedAugments>(() => ({}))
const useIodAugmentFilters = createCraftingSelection<string[]>(() => [])
const useIodAugmentFilterMode = createCraftingSelection<'OR' | 'AND'>(() => 'OR')
const useColorAugmentFilters = createCraftingSelection<string[]>(() => [])
const useColorAugmentFilterMode = createCraftingSelection<'OR' | 'AND'>(() => 'OR')

const DinosaurBonePage = () => {
  const [dataState, setDataState] = useState<DataState>({ status: 'loading' })
  const [recipeOpen, setRecipeOpen] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [family, setFamily] = useFamily()
  const [selectedItemName, setSelectedItemName] = useSelectedItemName()
  const [itemFilters, setItemFilters] = useItemFilters()
  const [itemFilterMode, setItemFilterMode] = useItemFilterMode()
  const [selectedAugments, setSelectedAugments] = useSelectedAugments()
  const [iodAugmentFilters, setIodAugmentFilters] = useIodAugmentFilters()
  const [iodAugmentFilterMode, setIodAugmentFilterMode] = useIodAugmentFilterMode()
  const [colorAugmentFilters, setColorAugmentFilters] = useColorAugmentFilters()
  const [colorAugmentFilterMode, setColorAugmentFilterMode] = useColorAugmentFilterMode()

  useEffect(() => {
    let active = true
    loadDinosaurBoneData()
      .then((data) => {
        if (active) setDataState({ status: 'loaded', data })
      })
      .catch((cause: unknown) => {
        if (active) setDataState({ status: 'error', cause })
      })
    return () => {
      active = false
    }
  }, [loadAttempt])

  const data = dataState.status === 'loaded' ? dataState.data : undefined
  const familyItems = useMemo(() => (data ? getItemsForFamily(data.indexes, family) : []), [data, family])
  const itemFilterOptions = useMemo(() => getFilterOptions(familyItems, getEffectNames), [familyItems])
  const filteredItems = useMemo(
    () => filterRecords(familyItems, itemFilters, itemFilterMode, getEffectNames),
    [familyItems, itemFilterMode, itemFilters]
  )
  const selectedItem = selectedItemName ? data?.indexes.itemByName.get(selectedItemName) : undefined
  const slots = useMemo(() => (selectedItem ? getAvailableSlots(selectedItem) : []), [selectedItem])
  const optionsBySlot = useMemo(() => {
    if (!data || !selectedItem) return new Map<string, readonly DinosaurBoneAugment[]>()
    return new Map(slots.map((slot) => [slot.id, getCompatibleAugments(slot.augmentType, data.indexes)]))
  }, [data, selectedItem, slots])
  const iodSlots = useMemo(() => slots.filter(({ augmentType }) => !isColorSlot(augmentType)), [slots])
  const colorSlots = useMemo(() => slots.filter(({ augmentType }) => isColorSlot(augmentType)), [slots])
  const iodAugmentFilterOptions = useMemo(
    () =>
      getFilterOptions(
        iodSlots.flatMap(({ id }) => optionsBySlot.get(id) ?? []),
        getAugmentEffectNames
      ),
    [iodSlots, optionsBySlot]
  )
  const colorAugmentFilterOptions = useMemo(
    () =>
      data?.enchantmentNames ??
      getFilterOptions(
        colorSlots.flatMap(({ id }) => optionsBySlot.get(id) ?? []),
        getAugmentEffectNames
      ),
    [colorSlots, optionsBySlot, data?.enchantmentNames]
  )
  const filteredOptionsBySlot = useMemo(
    () =>
      new Map(
        slots.map((slot) => {
          const options = optionsBySlot.get(slot.id) ?? []
          const colorSlot = isColorSlot(slot.augmentType)
          return [
            slot.id,
            filterRecords(
              options,
              colorSlot ? colorAugmentFilters : iodAugmentFilters,
              colorSlot ? colorAugmentFilterMode : iodAugmentFilterMode,
              getAugmentEffectNames
            )
          ] as const
        })
      ),
    [colorAugmentFilterMode, colorAugmentFilters, iodAugmentFilterMode, iodAugmentFilters, optionsBySlot, slots]
  )
  const selectedAugmentObjects = useMemo(
    () => (data ? getSelectedAugments(selectedItem, selectedAugments, data.indexes) : {}),
    [data, selectedAugments, selectedItem]
  )
  const selectedUpgradeEffects = useMemo(
    () => Object.values(selectedAugmentObjects).flatMap(({ effectsAdded }) => effectsAdded ?? []),
    [selectedAugmentObjects]
  )
  const finished = useMemo(
    () =>
      data
        ? calculateFinishedItem(selectedItem, selectedAugments, data.indexes)
        : { originalEffects: [], slots: [], emptySlots: [], setBonuses: [], warnings: [] },
    [data, selectedAugments, selectedItem]
  )
  const ingredients = useMemo(
    () => calculateCumulativeIngredients(selectedItem, selectedAugmentObjects),
    [selectedAugmentObjects, selectedItem]
  )
  const tools = useMemo<readonly WorkspaceTool[]>(
    () => [
      {
        id: 'finished-item',
        label: 'Finished Item',
        icon: selectedItem ? <ItemIcon item={selectedItem} size={20} /> : <IconFileInfo stroke={2} />,
        content: <FinishedItemTool finished={finished} />
      },
      {
        id: 'ingredients',
        label: 'Ingredients',
        icon: <IconListCheck stroke={2} />,
        content: <IngredientsTool finished={finished} ingredients={ingredients} />
      },
      {
        id: 'crafting-breakdown',
        label: 'Crafting Breakdown',
        icon: <IconListDetails stroke={2} />,
        content: <CraftingBreakdownTool finished={finished} />
      }
    ],
    [finished, ingredients, selectedItem]
  )

  const reset = () => {
    setFamily(initialFamily)
    setSelectedItemName(null)
    setItemFilters([])
    setItemFilterMode('AND')
    setSelectedAugments({})
    setIodAugmentFilters([])
    setIodAugmentFilterMode('OR')
    setColorAugmentFilters([])
    setColorAugmentFilterMode('OR')
  }

  const changeFamily = (value: string | null) => {
    if (!value || !itemFamilies.includes(value as ItemFamily)) return
    setFamily(value as ItemFamily)
    setSelectedItemName(null)
    setSelectedAugments({})
  }

  const changeItem = (value: string | null) => {
    setSelectedItemName(value)
    setSelectedAugments({})
  }

  const isComplete = slots.length > 0 && slots.every(({ id }) => Boolean(selectedAugments[id]))

  const renderCrafting = () => {
    if (dataState.status === 'loading')
      return (
        <Center mih={220} role='status' aria-live='polite'>
          <Stack align='center' gap='xs'>
            <Loader size='sm' />
            <Text c='dimmed' size='sm'>
              Loading Dinosaur Bone data…
            </Text>
          </Stack>
        </Center>
      )
    if (dataState.status === 'error')
      return (
        <Alert color='red' title={errorTitle(dataState.cause)} role='alert'>
          <Stack gap='sm' align='flex-start'>
            <Text size='sm'>The published Dinosaur Bone data could not be loaded. Try again shortly.</Text>
            {import.meta.env.DEV && dataState.cause instanceof Error && (
              <Text component='code' size='xs' style={{ overflowWrap: 'anywhere' }}>
                {dataState.cause.message}
              </Text>
            )}
            <Button
              size='sm'
              variant='light'
              onClick={() => {
                setDataState({ status: 'loading' })
                setLoadAttempt((attempt) => attempt + 1)
              }}
            >
              Retry
            </Button>
          </Stack>
        </Alert>
      )
    return (
      <>
        <Paper className={styles.surface} withBorder p='md'>
          <Stack gap='md'>
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <Select
                label='Item family'
                description={familySources[family]}
                data={itemFamilies.map((value) => ({ value, label: getFamilyLabel(value) }))}
                value={family}
                onChange={changeFamily}
                allowDeselect={false}
              />
              <Select
                label='Item'
                placeholder='Search for an item…'
                data={filteredItems.map(({ name }) => ({ value: name, label: name }))}
                value={selectedItem?.name ?? selectedItemName}
                onChange={changeItem}
                searchable
                clearable
                maxDropdownHeight={300}
                nothingFoundMessage='No items match this search and filter selection.'
              />
            </SimpleGrid>
            <MultiSelect
              label='Item effect filters'
              placeholder='Filter by effects'
              data={itemFilterOptions}
              value={itemFilters}
              onChange={setItemFilters}
              searchable
              clearable
              hidePickedOptions
              maxDropdownHeight={260}
            />
            <Group gap='xs' role='group' aria-label='Item filter mode'>
              {(['OR', 'AND'] as const).map((mode) => (
                <Button
                  key={mode}
                  variant={itemFilterMode === mode ? 'filled' : 'default'}
                  size='compact-sm'
                  aria-pressed={itemFilterMode === mode}
                  onClick={() => {
                    setItemFilterMode(mode)
                  }}
                >
                  {mode}
                </Button>
              ))}
              <Text size='xs' c='dimmed' aria-live='polite'>
                {String(filteredItems.length)} matching items
              </Text>
              {filteredItems.length === 0 && (
                <Text size='xs' c='dimmed'>
                  Clear filters to see this family’s items.
                </Text>
              )}
            </Group>
          </Stack>
        </Paper>

        {!selectedItem ? (
          <Alert color='blue' title='Select an item'>
            Choose an item to review its base properties and configure its crafting slots.
          </Alert>
        ) : (
          <>
            <ItemSummary item={selectedItem} />
            <Paper className={styles.surface} withBorder p='md'>
              <Stack gap='md'>
                <Group justify='space-between' align='flex-start' wrap='wrap'>
                  <Box>
                    <Title order={2} size='h3'>
                      Crafting slots
                    </Title>
                    <Text c='dimmed' size='sm'>
                      Search and select one compatible augment for each available slot.
                    </Text>
                  </Box>
                  {isComplete && <Badge color='green'>Configuration complete</Badge>}
                </Group>
                {slots.length === 0 ? (
                  <Alert color='blue' title='No configurable slots'>
                    This item has no configurable Dinosaur Bone slots.
                  </Alert>
                ) : (
                  <>
                    <SimpleGrid cols={{ base: 1, md: 2 }}>
                      {iodSlots.length > 0 && (
                        <Paper withBorder p='sm'>
                          <Stack gap='xs'>
                            <Box>
                              <Text fw={600}>Isle of Dread (IoD) augment filters</Text>
                              <Text c='dimmed' size='xs'>
                                Applies only to IoD crafting slots.
                              </Text>
                            </Box>
                            <MultiSelect
                              label='IoD augment effect filters'
                              placeholder='Filter IoD augments'
                              data={iodAugmentFilterOptions}
                              value={iodAugmentFilters}
                              onChange={setIodAugmentFilters}
                              searchable
                              clearable
                              hidePickedOptions
                              maxDropdownHeight={260}
                            />
                            <Group gap='xs' role='group' aria-label='IoD augment filter mode'>
                              {(['OR', 'AND'] as const).map((mode) => (
                                <Button
                                  key={mode}
                                  variant={iodAugmentFilterMode === mode ? 'filled' : 'default'}
                                  size='compact-sm'
                                  aria-pressed={iodAugmentFilterMode === mode}
                                  onClick={() => {
                                    setIodAugmentFilterMode(mode)
                                  }}
                                >
                                  {mode}
                                </Button>
                              ))}
                            </Group>
                          </Stack>
                        </Paper>
                      )}
                      {colorSlots.length > 0 && (
                        <Paper withBorder p='sm'>
                          <Stack gap='xs'>
                            <Box>
                              <Text fw={600}>Color augment filters</Text>
                              <Text c='dimmed' size='xs'>
                                Applies only to color augment slots.
                              </Text>
                            </Box>
                            <MultiSelect
                              label='Color augment effect filters'
                              placeholder='Filter color augments'
                              data={colorAugmentFilterOptions}
                              value={colorAugmentFilters}
                              onChange={setColorAugmentFilters}
                              searchable
                              clearable
                              hidePickedOptions
                              maxDropdownHeight={260}
                            />
                            <Group gap='xs' role='group' aria-label='Color augment filter mode'>
                              {(['OR', 'AND'] as const).map((mode) => (
                                <Button
                                  key={mode}
                                  variant={colorAugmentFilterMode === mode ? 'filled' : 'default'}
                                  size='compact-sm'
                                  aria-pressed={colorAugmentFilterMode === mode}
                                  onClick={() => {
                                    setColorAugmentFilterMode(mode)
                                  }}
                                >
                                  {mode}
                                </Button>
                              ))}
                            </Group>
                          </Stack>
                        </Paper>
                      )}
                    </SimpleGrid>
                    <Stack gap='xs'>
                      <ArtifactAbilityScoreNotice item={selectedItem} effects={selectedUpgradeEffects} />
                      <ColorAugmentLevelNotice item={selectedItem} slots={finished.slots} />
                    </Stack>
                    <Accordion variant='separated' multiple defaultValue={slots.slice(0, 1).map(({ id }) => id)}>
                      {slots.map((slot) => {
                        const options = filteredOptionsBySlot.get(slot.id) ?? []
                        const selectedName = selectedAugments[slot.id]
                        const selectedAugment = selectedName ? data?.indexes.augmentByName.get(selectedName) : undefined
                        return (
                          <Accordion.Item key={slot.id} value={slot.id}>
                            <Accordion.Control>
                              <Group justify='space-between' wrap='nowrap' pr='sm'>
                                <Text fw={600} style={{ overflowWrap: 'anywhere' }}>
                                  {slot.label}
                                </Text>
                                <Badge variant='light' color={selectedName ? 'green' : 'gray'}>
                                  {selectedName ? 'Configured' : 'Empty'}
                                </Badge>
                              </Group>
                            </Accordion.Control>
                            <Accordion.Panel>
                              <Stack gap='xs'>
                                <AugmentSelect
                                  hostLevel={Number(selectedItem.minLevel) || undefined}
                                  label={`${slot.label} augment`}
                                  slotType={slot.augmentType}
                                  enchantmentNames={isColorSlot(slot.augmentType) ? data?.enchantmentNames : undefined}
                                  placeholder={`Search ${slot.label} options…`}
                                  options={options.map((option) =>
                                    option.scoped ? { ...option, ...option.scoped } : option
                                  )}
                                  value={selectedAugment?.name ?? selectedName}
                                  onChange={(value) => {
                                    setSelectedAugments((current) => ({ ...current, [slot.id]: value }))
                                  }}
                                  nothingFoundMessage='No compatible augments match these filters.'
                                />
                                {selectedAugment && (
                                  <Box>
                                    {selectedAugment.scoped ? (
                                      <ScopedAugmentDetails
                                        augmentName={selectedAugment.name}
                                        {...selectedAugment.scoped}
                                      />
                                    ) : (
                                      <EffectList
                                        size='xs'
                                        effects={(selectedAugment.effectsAdded ?? []).map((effect) =>
                                          formatEffect(adjustEffectForArtifact(effect, selectedItem))
                                        )}
                                        empty='No effect text published.'
                                      />
                                    )}
                                    {!selectedAugment.scoped && selectedAugment.description && (
                                      <Text size='xs' mt='xs'>
                                        {selectedAugment.description}
                                      </Text>
                                    )}
                                  </Box>
                                )}
                              </Stack>
                            </Accordion.Panel>
                          </Accordion.Item>
                        )
                      })}
                    </Accordion>
                  </>
                )}
              </Stack>
            </Paper>
          </>
        )}
      </>
    )
  }

  return (
    <WorkspaceLayout tools={tools} toolPanelWidth='26.4rem'>
      <Container size='xl' py={{ base: 'md', sm: 'lg' }} px={{ base: 'md', sm: 'lg' }}>
        <Stack gap='lg'>
          <WorkspaceHeader
            title='Dinosaur Bone Crafting'
            icon={IconBone}
            description='Choose an item, configure its slots, and review the finished build and materials.'
            actions={
              <>
                <Button
                  size='compact-sm'
                  variant='light'
                  aria-haspopup='dialog'
                  onClick={() => {
                    setRecipeOpen(true)
                  }}
                >
                  Recipe example
                </Button>
                <Anchor href={knownIssuesUrl} target='_blank' rel='noreferrer' size='sm'>
                  Known issues and bug reports ↗
                </Anchor>
                <Button variant='subtle' size='sm' onClick={reset}>
                  Reset build
                </Button>
              </>
            }
          />

          <Modal
            opened={recipeOpen}
            onClose={() => {
              setRecipeOpen(false)
            }}
            title='Recipe example'
            closeButtonProps={{ 'aria-label': 'Close recipe example' }}
            keepMounted
            keepMountedMode='display-none'
            withinPortal={typeof document !== 'undefined'}
            centered
            size='lg'
          >
            <Stack gap='md'>
              <Title order={2} size='h4'>
                Craft a Dinosaur Bone Longbow for a Dexterity build
              </Title>
              <Text size='sm'>
                Craft the longbow, then fill its four Isle of Dread weapon slots. Leave the orange and purple slots open.
              </Text>
              <List size='sm' spacing='xs'>
                <List.Item>
                  <strong>Scale:</strong> Flamescale adds Adamantine and deals 15d6 fire damage on hit.
                </List.Item>
                <List.Item>
                  <strong>Fang:</strong> Flamefang adds Good alignment bypass and a chance to deal extra fire damage.
                </List.Item>
                <List.Item>
                  <strong>Claw:</strong> Shadowclaw grants a +2 Exceptional bonus to Dexterity.
                </List.Item>
                <List.Item>
                  <strong>Horn:</strong> Sparkhorn gives attacks and offensive spells a chance to apply multiple stacks of
                  Vulnerability.
                </List.Item>
              </List>
              <Text size='sm'>
                For the bow and all four upgrades, gather 175 each of Fossilized Raptor Claws, Fossilized Triceratops
                Horns, Fossilized Pteranodon Vertebrae, and Fossilized Ankylosaur Ribs. Shadowclaw also requires 100
                Fossilized Tyrannosaurus Teeth, and Sparkhorn requires 50 Black Pearls.
              </Text>
              <Text size='sm'>
                To compare the bow with your current gear, open the <Anchor href='/gear-planner'>DDO Gear Planner</Anchor>{' '}
                and select the Dinosaur Bone Longbow.
              </Text>
            </Stack>
          </Modal>

          {renderCrafting()}
        </Stack>
      </Container>
    </WorkspaceLayout>
  )
}

export default DinosaurBonePage
