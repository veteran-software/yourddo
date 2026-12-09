import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Center,
  Group,
  List,
  Loader,
  Modal,
  MultiSelect,
  Stack,
  Tabs,
  Text
} from '@mantine/core'
import {
  IconSparkles,
  IconBasket,
  IconShare,
  IconListDetails,
  IconHistory,
  IconQuestionMark,
  IconSearch
} from '@tabler/icons-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  PlannerEditActions,
  PlannerEditingHelp,
  PlannerHistoryTool,
  PlannerSaveWarning
} from '../../shared/layout/PlannerEditActions'
import { usePlannerAutosave } from '../../shared/layout/usePlannerAutosave'
import { usePlannerShortcuts } from '../../shared/layout/usePlannerShortcuts'
import { usePlannerHistory } from '../../shared/layout/usePlannerHistory'
import WorkspaceHeader from '../../shared/layout/WorkspaceHeader'
import layout from '../../shared/layout/PlannerWorkspace.module.css'
import WorkspaceLayout, { type WorkspaceTool } from '../../shared/layout/WorkspaceLayout.tsx'
import { InvalidEssenceCraftingDataError } from './data.ts'
import { useEssenceCraftingCatalog } from './useEssenceCraftingCatalog'
import { describePlanEdit } from './describePlanEdit'
import { EQUIPMENT_SLOTS, PET_COLLAR_SLOTS, type EquipmentSlotId } from './equipment.ts'
import type { EssenceCraftingData } from './essenceCrafting.types.ts'
import SharingTool from './SharingTool.tsx'
import IngredientsTool from './IngredientsTool.tsx'
import { calculatePlanMaterials } from './materialCalculations.ts'
import {
  decodeEssenceCraftingPermalink,
  type EssenceCraftingPermalinkDecodeFailure,
  type EssenceCraftingPermalinkDecodeResult,
  readEssenceCraftingPermalinkFromSearch,
  removeEssenceCraftingPermalinkFromCurrentUrl
} from './permalink.ts'
import EssencePlanWorkspace from './EssencePlanWorkspace'
import type { EssencePlanState } from './plannerState.ts'
import { loadEssenceCraftingPlan, saveEssenceCraftingPlan, type RecipeBinding } from './plannerStorage.ts'
import {
  describeEquipmentBlockers,
  type EquipmentChange,
  type EssencePlanAction,
  getEquipmentBlockers,
  transitionEssencePlan
} from './plannerTransitions.ts'
import RecipesTool from './RecipesTool.tsx'
import ShardLookup from './ShardLookup'
import lookupStyles from './ShardLookup.module.css'

type DataState =
  | { status: 'loading' }
  | { status: 'loaded'; data: EssenceCraftingData; plan: EssencePlanState; binding: RecipeBinding }
  | { status: 'error'; kind: 'load' | 'invalid'; cause: unknown }

type Confirmation =
  { type: 'deactivate-equipment-slot'; equipmentSlotId: EquipmentSlotId } | { type: 'reset-plan' } | null

const getErrorContent = (kind: Extract<DataState, { status: 'error' }>['kind']) =>
  kind === 'invalid'
    ? {
        title: 'Essence Crafting data is invalid',
        message: 'The published data does not match the structure required by this version of YourDDO.'
      }
    : {
        title: 'Essence Crafting data is unavailable',
        message: 'We could not load the crafting data. Check your connection and try again.'
      }

const getPermalinkErrorMessage = (reason: EssenceCraftingPermalinkDecodeFailure): string =>
  reason === 'unsupported-version'
    ? 'This Essence Crafting link uses a permalink version that is not supported. Your current plan was kept.'
    : 'This Essence Crafting link is invalid or damaged. Your current plan was kept.'

interface EquipmentConflict {
  change: EquipmentChange
  onApplied?: () => void
}

function EquipmentConflictDialog({
  equipmentConflict,
  plan,
  dispatch,
  onClose
}: Readonly<{
  equipmentConflict: EquipmentConflict | null
  plan: EssencePlanState
  dispatch: (action: EssencePlanAction) => void
  onClose: () => void
}>) {
  const blockers = equipmentConflict ? getEquipmentBlockers(plan, equipmentConflict.change) : []
  const conflictTargetId =
    equipmentConflict?.change.type === 'activate-equipment-slot' ? equipmentConflict.change.equipmentSlotId : undefined
  const conflictTarget = EQUIPMENT_SLOTS.find(({ id }) => id === conflictTargetId)

  return (
    <Modal opened={equipmentConflict !== null} onClose={onClose} title='Equipment conflict' centered>
      {equipmentConflict && (
        <Stack gap='md'>
          <Text>
            Unequip <strong>{describeEquipmentBlockers(plan, blockers)}</strong>{' '}
            {conflictTarget ? (
              <>
                to add <strong>{conflictTarget.label}</strong>?
              </>
            ) : (
              <>
                to use a <strong>two-handed Main Hand weapon</strong>?
              </>
            )}
          </Text>
          <Text size='sm' c='dimmed'>
            Unequipping removes the blocking item and its selections from this plan.
          </Text>
          <Group justify='flex-end'>
            <Button variant='default' onClick={onClose}>
              Cancel
            </Button>
            <Button
              color='red'
              onClick={() => {
                dispatch({ type: 'resolve-equipment-conflict', change: equipmentConflict.change, blockers })
                equipmentConflict.onApplied?.()
                onClose()
              }}
            >
              Unequip and continue
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  )
}

const EssenceCraftingPage = () => {
  const loadCatalog = useEssenceCraftingCatalog()
  const history = usePlannerHistory<DataState>(() => ({ status: 'loading' }), 'essence-crafting')
  const { current: dataState, edit, reset, clear } = history
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [confirmation, setConfirmation] = useState<Confirmation>(null)
  const [recipeOpen, setRecipeOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  usePlannerShortcuts({
    undo: history.canUndo ? history.undo : undefined,
    redo: history.canRedo ? history.redo : undefined,
    help: () => {
      setHelpOpen(true)
    }
  })
  const historyTool = useMemo<WorkspaceTool>(
    () => ({
      id: 'history',
      label: 'History',
      icon: <IconHistory stroke={2} />,
      content: <PlannerHistoryTool entries={history.entries} />
    }),
    [history.entries]
  )
  const [equipmentConflict, setEquipmentConflict] = useState<EquipmentConflict | null>(null)
  const binding = dataState.status === 'loaded' ? dataState.binding : 'bound'
  const setBinding = useCallback(
    (next: RecipeBinding) => {
      edit(
        (current) => current.status === 'loaded' && current.binding !== next ? { ...current, binding: next } : current,
        'Changed recipes to ' + (next === 'bound' ? 'Bound' : 'Unbound')
      )
    },
    [edit]
  )
  const [unreadableSave, setUnreadableSave] = useState(false)
  const autosave = usePlannerAutosave(
    dataState.status === 'loaded' && !unreadableSave ? dataState : null,
    (current) => saveEssenceCraftingPlan(current.plan, undefined, current.binding) && history.saveEntries()
  )
  const [view, setView] = useState<string | null>('plan')
  const [pendingLink, setPendingLink] = useState<Extract<EssenceCraftingPermalinkDecodeResult, { ok: true }>>()
  function dismissLink() {
    setPendingLink(undefined)
    removeEssenceCraftingPermalinkFromCurrentUrl()
  }
  const [permalinkError, setPermalinkError] = useState<string | null>(null)
  const [removedShardSelections, setRemovedShardSelections] = useState<readonly string[]>([])
  const permalinkToImportRef = useRef(readEssenceCraftingPermalinkFromSearch())
  const planMaterials = useMemo(
    () => (dataState.status === 'loaded' ? calculatePlanMaterials(dataState.data, dataState.plan, binding) : undefined),
    [binding, dataState]
  )
  const tools = useMemo<readonly WorkspaceTool[]>(
    () =>
      dataState.status === 'loaded' && planMaterials
        ? [
            {
              id: 'recipes',
              label: 'Recipes',
              icon: <IconListDetails stroke={2} />,
              content: (
                <RecipesTool
                  binding={binding}
                  data={dataState.data}
                  plan={dataState.plan}
                  planMaterials={planMaterials}
                  onBindingChange={setBinding}
                />
              )
            },
            {
              id: 'ingredients',
              label: 'Ingredients',
              icon: <IconBasket stroke={2} />,
              content: (
                <IngredientsTool
                  binding={binding}
                  data={dataState.data}
                  plan={dataState.plan}
                  planMaterials={planMaterials}
                  onBindingChange={setBinding}
                />
              )
            },
            historyTool,
            {
              id: 'sharing',
              label: 'Sharing',
              icon: <IconShare stroke={2} />,
              content: (
                <SharingTool
                  onRestore={({ plan, binding: restoredBinding }) => {
                    edit(
                      (current) =>
                        current.status === 'loaded' ? { ...current, plan, binding: restoredBinding } : current,
                      'Restored an Essence Crafting backup'
                    )
                  }}
                  binding={binding}
                  data={dataState.data}
                  plan={dataState.plan}
                  planMaterials={planMaterials}
                />
              )
            }
          ]
        : [],
    [binding, dataState, edit, historyTool, planMaterials, setBinding]
  )

  useEffect(() => {
    let active = true

    loadCatalog()
      .then(async (data) => {
        if (!active) return
        const encodedPermalink = permalinkToImportRef.current
        const decodedPermalink = encodedPermalink
          ? await decodeEssenceCraftingPermalink(data, encodedPermalink)
          : undefined
        if (!active) return
        const stored = loadEssenceCraftingPlan(data)
        setUnreadableSave(!!stored.unreadableSave)
        let incoming = decodedPermalink?.ok ? decodedPermalink : undefined
        if (
          incoming &&
          stored.source !== 'empty' &&
          (JSON.stringify(incoming.plan) !== JSON.stringify(stored.plan) ||
            (incoming.binding ?? 'bound') !== (stored.binding ?? 'bound'))
        ) {
          setPendingLink(incoming)
          incoming = undefined
        }
        const plan = incoming?.plan ?? stored.plan
        setRemovedShardSelections((incoming ? incoming.removedShardSelections : stored.removedShardSelections) ?? [])
        if (incoming) {
          removeEssenceCraftingPermalinkFromCurrentUrl()
          setPermalinkError(null)
        } else if (decodedPermalink && !decodedPermalink.ok) {
          setPermalinkError(getPermalinkErrorMessage(decodedPermalink.reason))
        }
        const initialBinding = (incoming ? incoming.binding : stored.binding) ?? 'bound'
        reset({ status: 'loaded', data, plan, binding: initialBinding })
      })
      .catch((cause: unknown) => {
        if (!active) return
        reset({
          status: 'error',
          kind: cause instanceof InvalidEssenceCraftingDataError ? 'invalid' : 'load',
          cause
        })
      })

    return () => {
      active = false
    }
  }, [loadAttempt, loadCatalog, reset])

  const dispatch = useCallback(
    (action: EssencePlanAction) => {
      edit(
        (current) => {
          if (current.status !== 'loaded') return current
          const plan = transitionEssencePlan(current.data, current.plan, action)
          return plan === current.plan ? current : { ...current, plan }
        },
        (previous) =>
          previous.status === 'loaded' ? describePlanEdit(action, previous.data, previous.plan) : undefined
      )
    },
    [edit]
  )

  const requestDeactivate = useCallback((equipmentSlotId: EquipmentSlotId) => {
    setConfirmation({ type: 'deactivate-equipment-slot', equipmentSlotId })
  }, [])

  const requestEquipmentChange = (change: EquipmentChange, onApplied?: () => void) => {
    if (dataState.status !== 'loaded') return
    if (getEquipmentBlockers(dataState.plan, change).length) {
      setEquipmentConflict({ change, onApplied })
    } else {
      dispatch(change)
      onApplied?.()
    }
  }

  const retry = () => {
    reset({ status: 'loading' })
    setLoadAttempt((attempt) => attempt + 1)
  }

  const confirm = () => {
    if (confirmation?.type === 'deactivate-equipment-slot') {
      dispatch({ type: 'deactivate-equipment-slot', equipmentSlotId: confirmation.equipmentSlotId })
    }
    if (confirmation?.type === 'reset-plan') {
      clear((current) =>
        current.status === 'loaded'
          ? { ...current, plan: transitionEssencePlan(current.data, current.plan, { type: 'reset-plan' }) }
          : current
      )
    }
    setConfirmation(null)
  }

  const confirmationSlot =
    confirmation?.type === 'deactivate-equipment-slot'
      ? EQUIPMENT_SLOTS.find(({ id }) => id === confirmation.equipmentSlotId)
      : undefined

  return (
    <WorkspaceLayout tools={view === 'plan' ? tools : [historyTool]} scrollMain={false}>
      <Stack className={layout.planner} gap='sm' p={{ base: 'xs', sm: 'md' }}>
        <WorkspaceHeader
          title='Essence Crafting'
          icon={IconSparkles}
          description='Plan your crafted gear or look up shard effects, compatible slots, and recipes.'
          actions={
            <Group gap='sm'>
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
              <ActionIcon
                variant='light'
                size='lg'
                aria-label='Essence Crafting help'
                aria-haspopup='dialog'
                title='Essence Crafting help'
                onClick={() => {
                  setHelpOpen(true)
                }}
              >
                <IconQuestionMark size={19} aria-hidden />
              </ActionIcon>
              <Anchor
                size='sm'
                href='https://github.com/veteran-software/yourddo/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22Essence%20Crafting%22'
                target='_blank'
                rel='noreferrer'
              >
                Known issues and bug reports ↗
              </Anchor>
            </Group>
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
        >
          <Stack gap='xs'>
            <Text size='sm'>
              If you&apos;re familiar with Cannith Crafting, start with this bound shard recipe to see how Essence
              Crafting works.
            </Text>
            <Text fw={600}>Bound Acid Resistance shard</Text>
            <List size='sm'>
              <List.Item>10 essences</List.Item>
              <List.Item>15 Strings of Prayer Beads</List.Item>
              <List.Item>5 Small Wooden Idols</List.Item>
            </List>
            <Text size='sm'>Apply the shard as the suffix on a minimum level 1 ring for +4 Acid Resistance.</Text>
          </Stack>
        </Modal>

        {autosave.saveFailed && <PlannerSaveWarning retry={autosave.retrySave} />}

        {dataState.status === 'loading' ? (
          <Center mih={160} role='status' aria-live='polite'>
            <Stack gap='xs' align='center'>
              <Loader size='sm' />
              <Text c='dimmed' size='sm'>
                Loading Essence Crafting data…
              </Text>
            </Stack>
          </Center>
        ) : null}

        {dataState.status === 'error' ? (
          <Alert color='red' title={getErrorContent(dataState.kind).title}>
            <Stack gap='sm' align='flex-start'>
              <Text size='sm'>{getErrorContent(dataState.kind).message}</Text>
              {import.meta.env.DEV ? (
                <Text c='dimmed' size='xs'>
                  {dataState.cause instanceof Error ? dataState.cause.message : String(dataState.cause)}
                </Text>
              ) : null}
              <Button size='sm' variant='light' onClick={retry}>
                Retry
              </Button>
            </Stack>
          </Alert>
        ) : null}

        {dataState.status === 'loaded' ? (
          <>
            {unreadableSave && (
              <Alert color='yellow' title='Saved plan could not be read'>
                <Text size='sm'>Your saved copy is preserved. Autosave is paused until you choose to replace it.</Text>
                <Button
                  variant='light'
                  onClick={() => {
                    setUnreadableSave(false)
                  }}
                >
                  Replace saved copy with current plan
                </Button>
              </Alert>
            )}
            {permalinkError ? (
              <Alert color='yellow' title='Permalink could not be loaded' role='status'>
                {permalinkError}
              </Alert>
            ) : null}
            {removedShardSelections.length > 0 && (
              <Alert
                color='yellow'
                title='Changed shard placements'
                role='status'
                withCloseButton
                onClose={() => {
                  setRemovedShardSelections([])
                }}
              >
                <Text size='sm'>Choose replacements for these saved selections under the published shard rules.</Text>
                <List size='sm'>
                  {removedShardSelections.map((selection) => (
                    <List.Item key={selection}>{selection}</List.Item>
                  ))}
                </List>
              </Alert>
            )}

            <Tabs
              value={view}
              onChange={setView}
              className={lookupStyles.tabs}
              classNames={{ panel: lookupStyles.panel }}
            >
              <Group justify='space-between' gap='xs'>
                <Tabs.List aria-label='Essence Crafting views'>
                  <Tabs.Tab value='plan' leftSection={<IconListDetails size={16} />}>
                    Crafting Plan
                  </Tabs.Tab>
                  <Tabs.Tab value='lookup' leftSection={<IconSearch size={16} />}>
                    Master Shard Lookup
                  </Tabs.Tab>
                </Tabs.List>
                <Group gap='xs' wrap='nowrap'>
                  <Text component='label' htmlFor='essence-pet-classes' size='sm' fw={600}>
                    Pet classes
                  </Text>
                  <MultiSelect
                    id='essence-pet-classes'
                    size='xs'
                    w={230}
                    placeholder={dataState.plan.petClasses?.length ? undefined : 'Select classes'}
                    data={PET_COLLAR_SLOTS.map(({ petClass }) => petClass)}
                    value={dataState.plan.petClasses ?? []}
                    onChange={(classes) => {
                      dispatch({ type: 'set-pet-classes', classes })
                    }}
                  />
                </Group>
              </Group>
              <Tabs.Panel value='plan' data-active={view === 'plan' || undefined}>
                <EssencePlanWorkspace
                  tools={tools}
                  data={dataState.data}
                  plan={dataState.plan}
                  hasEditHistory={history.entries.length > 0}
                  editActions={<PlannerEditActions {...history} />}
                  onAction={(action) => {
                    if (action.type === 'set-two-handed') requestEquipmentChange(action)
                    else dispatch(action)
                  }}
                  onRequestActivate={(equipmentSlotId, onActivated) => {
                    requestEquipmentChange({ type: 'activate-equipment-slot', equipmentSlotId }, onActivated)
                  }}
                  onRequestDeactivate={requestDeactivate}
                  onRequestReset={() => {
                    setConfirmation({ type: 'reset-plan' })
                  }}
                />
              </Tabs.Panel>
              <Tabs.Panel value='lookup' data-active={view === 'lookup' || undefined}>
                <ShardLookup data={dataState.data} plan={dataState.plan} onAction={dispatch} />
              </Tabs.Panel>
            </Tabs>
            <EquipmentConflictDialog
              equipmentConflict={equipmentConflict}
              plan={dataState.plan}
              dispatch={dispatch}
              onClose={() => {
                setEquipmentConflict(null)
              }}
            />
          </>
        ) : null}
      </Stack>

      <Modal opened={!!pendingLink} onClose={dismissLink} title='Open shared crafting plan?' centered>
        <Text>Opening this link replaces the crafting plan saved in this tab.</Text>
        <Group justify='flex-end' mt='md'>
          <Button variant='default' data-autofocus onClick={dismissLink}>
            Keep current plan
          </Button>
          <Button
            onClick={() => {
              if (!pendingLink) return
              const { plan, binding: linkedBinding = 'bound' } = pendingLink
              edit(
                (current) => (current.status === 'loaded' ? { ...current, plan, binding: linkedBinding } : current),
                'Opened shared crafting plan'
              )
              setRemovedShardSelections(pendingLink.removedShardSelections ?? [])
              dismissLink()
            }}
          >
            Open shared plan
          </Button>
        </Group>
      </Modal>
      <Modal
        opened={helpOpen}
        onClose={() => {
          setHelpOpen(false)
        }}
        title='Essence Crafting help'
        closeButtonProps={{ 'aria-label': 'Close Essence Crafting help' }}
        size='lg'
        centered
      >
        <Stack gap='md'>
          <PlannerEditingHelp />
          <Alert title='Search for what the effect does' icon={<IconSearch size={18} />}>
            Looking for <strong>Deception</strong>? Search for <strong>Sneak Attack</strong> in Master Shard Lookup. The
            catalog lists the underlying effects that improve sneak attacks. If a search comes up empty, try the stat or
            mechanic you want to improve.
          </Alert>
          <List type='ordered' spacing='sm' size='sm'>
            <List.Item>
              Set <strong>Master ML</strong> to choose the default minimum level for the plan. You can override it for
              an individual item.
            </List.Item>
            <List.Item>
              Choose an <strong>equipment slot</strong>, then pick its prefix and suffix. The Mark of House Cannith lets
              you apply an extra effect on eligible items.
            </List.Item>
            <List.Item>
              Use <strong>Master Shard Lookup</strong> to preview effects and compare bound and unbound recipes. Click a
              compatible equipment slot in the shard details to apply the effect to your plan.
            </List.Item>
            <List.Item>
              Open <strong>Recipes</strong> for the crafting steps, <strong>Ingredients</strong> for the plan totals, or{' '}
              <strong>Sharing</strong> to copy a plan link.
            </List.Item>
          </List>
        </Stack>
      </Modal>

      <Modal
        opened={confirmation !== null}
        onClose={() => {
          setConfirmation(null)
        }}
        title={
          confirmation?.type === 'reset-plan'
            ? 'Reset the entire plan?'
            : `Remove ${confirmationSlot?.label ?? 'item'}?`
        }
        centered
      >
        <Stack gap='md'>
          <Text>
            {confirmation?.type === 'reset-plan'
              ? 'This removes every planned item and clears edit history. You cannot undo this reset.'
              : `This removes the ${confirmationSlot?.label ?? 'selected'} item and all of its selections.`}
          </Text>
          <Group justify='flex-end'>
            <Button
              variant='default'
              onClick={() => {
                setConfirmation(null)
              }}
            >
              Cancel
            </Button>
            <Button color='red' onClick={confirm}>
              {confirmation?.type === 'reset-plan' ? 'Reset plan' : 'Remove item'}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </WorkspaceLayout>
  )
}

export default EssenceCraftingPage
