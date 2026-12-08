import { useCraftingPermalink } from '../../shared/layout/useCraftingPermalink'
import ItemIcon from '../../shared/items/ItemIcon'
import { createCraftingSelection } from '../../shared/layout/craftingSession'
import {
  Alert,
  Anchor,
  Button,
  Center,
  Grid,
  List,
  Loader,
  Modal,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Title
} from '@mantine/core'
import { IconHammer, IconFileInfo, IconListCheck, IconListDetails, IconShare } from '@tabler/icons-react'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import WorkspaceHeader from '../../shared/layout/WorkspaceHeader'
import styles from '../../shared/layout/workspace.module.css'
import WorkspaceLayout from '../../shared/layout/WorkspaceLayout.tsx'
import { EffectDetails, OptionBadges, SpellDetails } from './components/EffectDetails.tsx'
import {
  loadHeroicGreenSteelInitialData,
  loadHeroicGreenSteelTier2Data,
  loadHeroicGreenSteelTier3Data
} from './data.ts'
import type {
  HgsInitialData,
  HgsSelection,
  HgsSpell,
  HgsTier2Data,
  HgsTier3Data,
  HgsTierOption
} from './heroicGreenSteel.types.ts'
import {
  applyHgsSelection,
  createHgsValidCombinations,
  emptyHgsSelection,
  getAvailableHgsOptionIds,
  resolveEffects,
  resolveSpell
} from './logic.ts'
import { toHgsSelectOptions } from './selectOptions.ts'
import { decodeHgsPermalink, encodeHgsPermalink, HGS_PERMALINK_QUERY_PARAMETER, validateHgsBuild } from './sharing.ts'
import BuildSummaryTool from './tools/BuildSummaryTool.tsx'
import CraftingBreakdownTool from './tools/CraftingBreakdownTool.tsx'
import IngredientsTool from './tools/IngredientsTool.tsx'
import SharingTool from './tools/SharingTool.tsx'

type LoadState<T> = { status: 'idle' | 'loading' } | { status: 'loaded'; data: T } | { status: 'error'; cause: unknown }

const issuesUrl =
  'https://github.com/veteran-software/yourddo/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22Heroic%20Green%20Steel%22'

const altarLabels = {
  base: 'Eldritch Altar of Fecundity',
  tier1: 'Altar of Invasion',
  tier2: 'Altar of Subjugation',
  tier3: 'Altar of Devastation'
} as const

const Loading = ({ children }: { children: string }) => (
  <Center mih={120} role='status' aria-live='polite'>
    <Stack align='center' gap='xs'>
      <Loader size='sm' />
      <Text c='dimmed' size='sm'>
        {children}
      </Text>
    </Stack>
  </Center>
)

const LoadError = ({ message, cause, retry }: { message: string; cause: unknown; retry: () => void }) => (
  <Alert color='red' title='Crafting data is unavailable' aria-live='assertive'>
    <Stack gap='sm' align='flex-start'>
      <Text size='sm'>{message}</Text>
      {import.meta.env.DEV ? (
        <Text c='dimmed' size='xs'>
          {cause instanceof Error ? cause.message : String(cause)}
        </Text>
      ) : null}
      <Button size='sm' variant='light' onClick={retry}>
        Retry
      </Button>
    </Stack>
  </Alert>
)

const optionLabel = (option: HgsTierOption, data: HgsInitialData) => {
  return option.effectIds
    .map((id) => data.effectById.get(id)?.displayName)
    .filter(Boolean)
    .join(', ')
}

const useSelection = createCraftingSelection<HgsSelection>(() => emptyHgsSelection)

const pending = (state: LoadState<unknown>) => state.status === 'idle' || state.status === 'loading'

const baseItemPrompt = (
  <Text c='dimmed' size='sm'>
    Select a base item first.
  </Text>
)
type TierAvailabilityProps = Readonly<{
  hasBase: boolean
  state: LoadState<unknown>
  prerequisite: LoadState<unknown>
  loading: string
  error: string
  unavailable: string
  retry: () => void
  children: ReactNode
}>

function TierAvailability({
  hasBase,
  state,
  prerequisite,
  loading,
  error,
  unavailable,
  retry,
  children
}: TierAvailabilityProps) {
  if (!hasBase) return baseItemPrompt
  if (state.status === 'error') return <LoadError message={error} cause={state.cause} retry={retry} />
  if (pending(state) || pending(prerequisite)) return <Loading>{loading}</Loading>
  if (prerequisite.status === 'error') return <Alert color='yellow'>{unavailable}</Alert>
  return children
}

type UpgradeSelectProps = Readonly<{
  label: string
  placeholder: string
  empty: string
  options: readonly HgsTierOption[]
  initial: HgsInitialData
  value: number | null
  onChange: (value: number | null) => void
}>

function UpgradeSelect({ label, placeholder, empty, options, initial, value, onChange }: UpgradeSelectProps) {
  if (!options.length) return <Alert color='yellow'>{empty}</Alert>
  return (
    <Select
      label={label}
      placeholder={placeholder}
      searchable
      clearable
      data={toHgsSelectOptions(options, (option) => optionLabel(option, initial))}
      value={value?.toString() ?? null}
      onChange={(selected) => {
        onChange(selected ? Number(selected) : null)
      }}
    />
  )
}

const selectedEffects = (initial: HgsInitialData | null, tier?: HgsTierOption) =>
  initial && tier ? resolveEffects(tier.effectIds, initial.effectById) : []
const HeroicGreenSteelPage = () => {
  const [recipeOpen, setRecipeOpen] = useState(false)
  const [initialState, setInitialState] = useState<LoadState<HgsInitialData>>({ status: 'loading' })
  const [tier2State, setTier2State] = useState<LoadState<HgsTier2Data>>({ status: 'idle' })
  const [tier3State, setTier3State] = useState<LoadState<HgsTier3Data>>({ status: 'idle' })
  const [initialAttempt, setInitialAttempt] = useState(0)
  const [tier2Attempt, setTier2Attempt] = useState(0)
  const [tier3Attempt, setTier3Attempt] = useState(0)
  const [selection, setSelection] = useSelection()
  const [permalinkError, setPermalinkError] = useState<string | null>(null)
  const handledPermalink = useRef<string | null>(null)
  const { permalink, edit: editSelection } = useCraftingPermalink(HGS_PERMALINK_QUERY_PARAMETER, encodeHgsPermalink, setSelection)

  const initial = initialState.status === 'loaded' ? initialState.data : null
  const needsTiers = selection.selectedBaseItemId !== null || Boolean(permalink)
  const tier2Data = tier2State.status === 'loaded' ? tier2State.data : null
  const tier3Data = tier3State.status === 'loaded' ? tier3State.data : null
  const baseItem = initial?.baseItemById.get(selection.selectedBaseItemId ?? -1)
  const tier1 = initial?.tier1ById.get(selection.selectedTier1Id ?? -1)
  const tier2 = tier2Data?.tier2ById.get(selection.selectedTier2Id ?? -1)
  const tier3 =
    selection.selectedTier3Mode === 'basic'
      ? tier3Data?.tier3BasicById.get(selection.selectedTier3Id ?? -1)
      : tier3Data?.tier3FocusedById.get(selection.selectedTier3Id ?? -1)
  const hasSelection = Object.values(selection).some((value) => value !== null)

  useEffect(() => {
    let active = true
    loadHeroicGreenSteelInitialData()
      .then((data) => {
        if (active) setInitialState({ status: 'loaded', data })
      })
      .catch((cause: unknown) => {
        if (active) setInitialState({ status: 'error', cause })
      })
    return () => {
      active = false
    }
  }, [initialAttempt])

  useEffect(() => {
    if (!needsTiers) return
    let active = true
    setTier2State({ status: 'loading' })
    loadHeroicGreenSteelTier2Data()
      .then((data) => {
        if (active) setTier2State({ status: 'loaded', data })
      })
      .catch((cause: unknown) => {
        if (active) setTier2State({ status: 'error', cause })
      })
    return () => {
      active = false
    }
  }, [needsTiers, tier2Attempt])

  useEffect(() => {
    if (!needsTiers) return
    let active = true
    setTier3State({ status: 'loading' })
    loadHeroicGreenSteelTier3Data()
      .then((data) => {
        if (active) setTier3State({ status: 'loaded', data })
      })
      .catch((cause: unknown) => {
        if (active) setTier3State({ status: 'error', cause })
      })
    return () => {
      active = false
    }
  }, [needsTiers, tier3Attempt])

  const validCombinations = useMemo(
    () =>
      initial && tier2Data && tier3Data
        ? createHgsValidCombinations(initial.tier1, tier2Data.tier2, tier3Data.tier3Basic, tier3Data.tier3Focused)
        : null,
    [initial, tier2Data, tier3Data]
  )
  const availableOptionIds = useMemo(
    () =>
      initial && validCombinations
        ? getAvailableHgsOptionIds(validCombinations, selection, initial.baseItemById)
        : null,
    [initial, selection, validCombinations]
  )
  const spellOptions = useMemo(
    () =>
      tier2Data && availableOptionIds
        ? [...availableOptionIds.spell]
            .map((id) => resolveSpell(id, tier2Data.spellById))
            .filter((spell): spell is HgsSpell => spell !== undefined)
        : [],
    [availableOptionIds, tier2Data]
  )
  const tier1Options = useMemo(
    () =>
      initial && baseItem
        ? initial.tier1.filter(
            (option) =>
              option.type === baseItem.type && (!availableOptionIds || availableOptionIds.tier1.has(option.id))
          )
        : [],
    [availableOptionIds, baseItem, initial]
  )
  const tier2Options = useMemo(
    () =>
      tier2Data && availableOptionIds
        ? tier2Data.tier2.filter((option) => availableOptionIds.tier2.has(option.id))
        : [],
    [availableOptionIds, tier2Data]
  )
  const basicOptions = useMemo(
    () =>
      tier3Data && availableOptionIds
        ? tier3Data.tier3Basic.filter((option) => availableOptionIds.tier3.has(option.id))
        : [],
    [availableOptionIds, tier3Data]
  )
  const focusedOptions = useMemo(
    () =>
      tier3Data && availableOptionIds
        ? tier3Data.tier3Focused.filter((option) => availableOptionIds.tier3.has(option.id))
        : [],
    [availableOptionIds, tier3Data]
  )
  const tier3Options = selection.selectedTier3Mode === 'basic' ? basicOptions : focusedOptions

  const tier1Effects = selectedEffects(initial, tier1)
  const tier2Effects = selectedEffects(initial, tier2)
  const tier3Effects = selectedEffects(initial, tier3)
  const spell = tier2Data && tier2 ? resolveSpell(tier2.spellId, tier2Data.spellById) : undefined
  const desiredSpell = tier2Data ? resolveSpell(selection.selectedSpellId ?? undefined, tier2Data.spellById) : undefined
  const recipeIds = useMemo(
    () =>
      [baseItem?.recipeId, tier1?.recipeId, tier2?.recipeId, tier3?.recipeId].filter(
        (id): id is number => id !== undefined
      ),
    [baseItem, tier1, tier2, tier3]
  )

  const updateSelection = <K extends keyof HgsSelection>(field: K, value: HgsSelection[K]) => {
    if (initial) editSelection(applyHgsSelection(selection, field, value, validCombinations, initial.baseItemById))
  }

  useEffect(() => {
    if (!permalink) {
      handledPermalink.current = null
      setPermalinkError(null)
      return
    }
    if (
      handledPermalink.current === permalink ||
      !initial ||
      !tier2Data ||
      !tier3Data ||
      !validCombinations
    )
      return
    handledPermalink.current = permalink
    setPermalinkError(null)
    try {
      setSelection(
        validateHgsBuild(decodeHgsPermalink(permalink), {
          initial,
          tier2: tier2Data,
          tier3: tier3Data,
          combinations: validCombinations
        })
      )
    } catch (cause) {
      setPermalinkError(cause instanceof Error ? cause.message : 'Invalid HGS permalink')
    }
  }, [initial, permalink, tier2Data, tier3Data, validCombinations, setSelection])

  const tools = initial
    ? [
        {
          id: 'sharing',
          label: 'Sharing',
          icon: <IconShare size={20} />,
          content: (
            <SharingTool
              selection={selection}
              initial={initial}
              tier2={tier2Data ?? undefined}
              tier3={tier3Data ?? undefined}
              combinations={validCombinations ?? undefined}
              onImport={editSelection}
            />
          )
        },
        {
          id: 'summary',
          label: 'Build Summary',
          icon: baseItem ? <ItemIcon item={baseItem} size={20} /> : <IconFileInfo size={20} />,
          content: (
            <BuildSummaryTool
              baseItem={baseItem}
              tier1={tier1}
              tier1Effects={tier1Effects}
              tier2={tier2}
              tier2Effects={tier2Effects}
              spell={spell}
              tier3Mode={selection.selectedTier3Mode}
              tier3={tier3}
              tier3Effects={tier3Effects}
            />
          )
        },
        {
          id: 'ingredients',
          label: 'Ingredients',
          icon: <IconListCheck size={20} />,
          content: <IngredientsTool baseItem={baseItem} recipeIds={recipeIds} />
        },
        {
          id: 'breakdown',
          label: 'Crafting Breakdown',
          icon: <IconListDetails size={20} />,
          content: (
            <CraftingBreakdownTool baseItem={baseItem} recipeIds={recipeIds} devices={initial.manifest.devices} />
          )
        }
      ]
    : []

  const retryTier2 = () => {
    setTier2State({ status: 'loading' })
    setTier2Attempt((value) => value + 1)
  }
  const retryTier3 = () => {
    setTier3State({ status: 'loading' })
    setTier3Attempt((value) => value + 1)
  }
  const hasBaseForTier = (status: LoadState<unknown>['status']) => Boolean(baseItem) || (Boolean(permalink) && status === 'error')
  const renderAltars = () => {
    if (initialState.status === 'loading') return <Loading>Loading Heroic Green Steel base options…</Loading>
    if (initialState.status === 'error')
      return (
        <LoadError
          message='We could not load the Heroic Green Steel catalog. Check your connection and try again.'
          cause={initialState.cause}
          retry={() => {
            editSelection(emptyHgsSelection)
            setInitialState({ status: 'loading' })
            setInitialAttempt((value) => value + 1)
          }}
        />
      )
    if (!initial) return null
    return (
      <Stack gap='md'>
        {permalinkError ? (
          <Alert color='red' title='Build link could not be loaded'>
            {permalinkError}
          </Alert>
        ) : null}
        <Paper className={styles.surface} component='section' aria-labelledby='hgs-base-title' withBorder p='md'>
          <Stack gap='sm'>
            <Title order={2} size='h3' id='hgs-base-title'>
              {altarLabels.base}
            </Title>
            <Select
              label='Green Steel base item'
              placeholder='Search weapons and equipment…'
              searchable
              clearable
              w='100%'
              maw={520}
              data={[
                {
                  group: 'Weapons',
                  items: toHgsSelectOptions(
                    initial.baseItems.filter(({ type }) => type === 'weapon'),
                    (item) => item.name
                  )
                },
                {
                  group: 'Equipment',
                  items: toHgsSelectOptions(
                    initial.baseItems.filter(({ type }) => type === 'equipment'),
                    (item) => item.name
                  )
                }
              ]}
              value={selection.selectedBaseItemId?.toString() ?? null}
              onChange={(value) => {
                updateSelection('selectedBaseItemId', value ? Number(value) : null)
              }}
            />
            {baseItem ? (
              <Text size='sm'>{baseItem.description}</Text>
            ) : (
              <Text c='dimmed' size='sm'>
                Select a Green Steel base item to begin.
              </Text>
            )}
          </Stack>
        </Paper>

        <Paper className={styles.surface} component='section' aria-labelledby='hgs-spell-title' withBorder p='md'>
          <Stack gap='sm'>
            <Title order={2} size='h3' id='hgs-spell-title'>
              Desired Spell
            </Title>
            <Grid gap='md'>
              <Grid.Col span={{ base: 12, md: 5 }}>
                <TierAvailability
                  hasBase={hasBaseForTier(tier2State.status)}
                  state={tier2State}
                  prerequisite={tier3State}
                  loading='Loading available spells…'
                  error='Available spells could not be loaded.'
                  unavailable='Spell compatibility is unavailable until Tier 3 data loads.'
                  retry={retryTier2}
                >
                  <Select
                    label='Spell'
                    placeholder='Select a spell...'
                    searchable
                    clearable
                    w='100%'
                    data={toHgsSelectOptions(spellOptions, (spellOption) => spellOption.name)}
                    value={selection.selectedSpellId?.toString() ?? null}
                    onChange={(value) => {
                      updateSelection('selectedSpellId', value ? Number(value) : null)
                    }}
                  />
                </TierAvailability>
              </Grid.Col>
              <Grid.Col span={{ base: 12, md: 7 }}>
                {desiredSpell ? (
                  <Paper withBorder p='sm'>
                    <SpellDetails spell={desiredSpell} />
                  </Paper>
                ) : (
                  <Text c='dimmed' size='sm'>
                    Select a spell to view its details.
                  </Text>
                )}
              </Grid.Col>
            </Grid>
          </Stack>
        </Paper>

        <Grid gap='md' data-testid='hgs-tier-grid'>
          <Grid.Col span={{ base: 12, md: 6 }}>
            <Paper className={styles.surface} component='section' aria-labelledby='hgs-tier1-title' withBorder p='md'>
              <Stack gap='sm'>
                <Title order={2} size='h3' id='hgs-tier1-title'>
                  {altarLabels.tier1}
                </Title>
                {baseItem ? (
                  <UpgradeSelect
                    label='Tier 1 upgrade'
                    placeholder='Choose focus, essence, and gem…'
                    empty='No compatible Tier 1 options were published for this item.'
                    options={tier1Options}
                    initial={initial}
                    value={selection.selectedTier1Id}
                    onChange={(value) => {
                      updateSelection('selectedTier1Id', value)
                    }}
                  />
                ) : (
                  baseItemPrompt
                )}
                {tier1 ? (
                  <>
                    <OptionBadges option={tier1} />
                    <EffectDetails effects={tier1Effects} />
                  </>
                ) : null}
              </Stack>
            </Paper>
          </Grid.Col>

          <Grid.Col span={{ base: 12, md: 6 }}>
            <Paper className={styles.surface} component='section' aria-labelledby='hgs-tier2-title' withBorder p='md'>
              <Stack gap='sm'>
                <Title order={2} size='h3' id='hgs-tier2-title'>
                  {altarLabels.tier2}
                </Title>
                <TierAvailability
                  hasBase={hasBaseForTier(tier2State.status)}
                  state={tier2State}
                  prerequisite={tier3State}
                  loading='Loading Tier 2 upgrades and spells…'
                  error='Tier 2 upgrades could not be loaded.'
                  unavailable='Tier 2 compatibility is unavailable until Tier 3 data loads.'
                  retry={retryTier2}
                >
                  <UpgradeSelect
                    label='Tier 2 upgrade'
                    placeholder='Choose a compatible upgrade…'
                    empty='No Tier 2 options are compatible with the current selections.'
                    options={tier2Options}
                    initial={initial}
                    value={selection.selectedTier2Id}
                    onChange={(value) => {
                      updateSelection('selectedTier2Id', value)
                    }}
                  />
                </TierAvailability>
                {tier2 ? (
                  <>
                    <OptionBadges option={tier2} />
                    <EffectDetails effects={tier2Effects} />
                  </>
                ) : null}
              </Stack>
            </Paper>
          </Grid.Col>

          <Grid.Col span={12}>
            <Paper className={styles.surface} component='section' aria-labelledby='hgs-tier3-title' withBorder p='md'>
              <Stack gap='sm'>
                <Title order={2} size='h3' id='hgs-tier3-title'>
                  {altarLabels.tier3}
                </Title>
                <TierAvailability
                  hasBase={hasBaseForTier(tier3State.status)}
                  state={tier3State}
                  prerequisite={tier2State}
                  loading='Loading Tier 3 upgrades…'
                  error='Tier 3 upgrades could not be loaded.'
                  unavailable='Tier 3 compatibility is unavailable until Tier 2 data loads.'
                  retry={retryTier3}
                >
                  <SegmentedControl
                    aria-label='Tier 3 mode'
                    value={selection.selectedTier3Mode ?? ''}
                    onChange={(value) => {
                      if (value === 'basic' || value === 'focused') updateSelection('selectedTier3Mode', value)
                    }}
                    data={[
                      { label: 'Basic', value: 'basic' },
                      { label: 'Focused', value: 'focused' }
                    ]}
                    fullWidth
                  />
                  {!selection.selectedTier3Mode ? (
                    <Text c='dimmed' size='sm'>
                      Choose Basic or Focused to see compatible Tier 3 upgrades.
                    </Text>
                  ) : (
                    <UpgradeSelect
                      label={`Tier 3 ${selection.selectedTier3Mode === 'basic' ? 'Basic' : 'Focused'} upgrade`}
                      placeholder='Choose a final upgrade…'
                      empty='No compatible Tier 3 options were published for this mode.'
                      options={tier3Options}
                      initial={initial}
                      value={selection.selectedTier3Id}
                      onChange={(value) => {
                        updateSelection('selectedTier3Id', value)
                      }}
                    />
                  )}
                </TierAvailability>
                {tier3 ? (
                  <>
                    <OptionBadges option={tier3} />
                    <EffectDetails effects={tier3Effects} />
                  </>
                ) : null}
              </Stack>
            </Paper>
          </Grid.Col>
        </Grid>
      </Stack>
    )
  }
  return (
    <WorkspaceLayout tools={tools}>
      <Stack gap='lg' p={{ base: 'md', sm: 'lg' }} maw={1100} mx='auto'>
        <WorkspaceHeader
          title='Heroic Green Steel Crafting'
          icon={IconHammer}
          description='Build a Heroic Green Steel item through each Shroud altar.'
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
              <Anchor href={issuesUrl} target='_blank' rel='noreferrer' size='sm'>
                Known issues / bug reports
              </Anchor>
              <Button
                variant='subtle'
                color='gray'
                disabled={!hasSelection}
                onClick={() => {
                  editSelection(emptyHgsSelection)
                }}
              >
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
              Craft a Green Steel Maul with Greater Disruption
            </Title>
            <List type='ordered' size='sm' spacing='xs'>
              <List.Item>Craft the Green Steel Maul blank at the Eldritch Altar of Fecundity.</List.Item>
              <List.Item>
                At the Altar of Invasion, imbue a Shard of Power with the Material Positive Dominion recipe.
                Apply it to the maul to add Holy.
              </List.Item>
              <List.Item>
                At the Altar of Subjugation, repeat Material Positive Dominion with a Shard of Great Power.
                Apply it to add Good Burst and Aspect of Positive Energy.
              </List.Item>
              <List.Item>
                At the Altar of Devastation, choose the single-shard Material Positive Energy Dominion focused upgrade.
                Imbue a Shard of Supreme Power and apply it to add Good Blast and Greater Disruption.
              </List.Item>
            </List>
            <Text fw={600}>Total ingredients for one finished maul</Text>
            <List size='sm' spacing='xs'>
              <List.Item>
                For the blank, gather 1 Bitterscrub Fungus, 3 Chipmunk Funk, 3 Glistening Pebbles, 2 Green Briar Twigs,
                1 Lammanian Lily Petals, 2 Locust Husks, and 4 Eberron Energy Cells.
                Add one Shavarath Stone each of Battle, Foresight, Might, Strategy, and Victory.
              </List.Item>
              <List.Item>
                For the upgrades, gather one each of the three shards named above and 5 each of the low, medium,
                and high Shavarath Energy Cells.
              </List.Item>
              <List.Item>
                Collect the following quantities in each size (small, medium, and large): 3 Devil Scales,
                2 Glowing Arrowheads, 2 Gnawed Bones, 1 Length of Infernal Chain, 2 Sulfurous Stones, and
                2 Twisted Shrapnel. That comes to 12 small, 12 medium, and 12 large ingredients.
              </List.Item>
            </List>
          </Stack>
        </Modal>

        {renderAltars()}
      </Stack>
    </WorkspaceLayout>
  )
}

export default HeroicGreenSteelPage
