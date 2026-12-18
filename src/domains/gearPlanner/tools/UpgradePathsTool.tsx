import ChangeSummary from '../components/ChangeSummary'
import { keyedEntries } from '../../../shared/ui/keyedEntries'
import { useEffect, useMemo, useState } from 'react'
import {
  Badge,
  Button,
  Checkbox,
  Group,
  MultiSelect,
  Select,
  SegmentedControl,
  Stack,
  Text,
  Autocomplete
} from '@mantine/core'
import StatObjectivePicker from './StatObjectivePicker'
import { bonusLabel, skillObjective, spellObjective } from '../statObjectives'
import type { GearPlannerEffectSource } from '../effects'
import { IconRoute } from '@tabler/icons-react'
import type { EssenceCraftingData } from '../../essenceCrafting/essenceCrafting.types'
import { ownerSlots, type GearOwner } from '../character'
import LoadoutComparison from '../components/LoadoutComparison'
import { isMythicCraftEffect, withoutMythicRolls } from '../mythicCrafting'
import type { GearPlannerData } from '../gearPlanner.types'
import { setTierOption, type GearPlannerSetState } from '../sets'
import type { GearPlannerSetup } from '../setups'
import { useStatCatalog } from './useStatCatalog'
import { focusSummary } from '../focusStats'
import SuggestedAugments from '../components/SuggestedAugments'
import UpgradeAugmentFilter from '../components/UpgradeAugmentFilter'
import { troveCharacterNames } from '../trove'
import { useTroveInventory } from '../troveContext'
import { searchUpgradePaths, type PathRequest, type UpgradePath } from '../upgradePaths'
import type { RegearRequest } from '../regear'
import { RegearOptions } from './RegearTool'
import css from './UpgradePaths.module.css'

interface Props {
  setup: GearPlannerSetup
  owner: GearOwner
  data: GearPlannerData
  essence: EssenceCraftingData
}

function initialPathObjective(initial: PathRequest | undefined, enchantmentNames: readonly string[] | undefined) {
  if (initial?.kind === 'Stat' && !enchantmentNames?.includes(initial.objective))
    return spellObjective(initial.objective)?.name ?? skillObjective(initial.objective)
  return initial?.objective ?? null
}

export function UpgradePathsTool({
  setup,
  owner,
  data,
  sets,
  effects,
  onFind,
  initial
}: Omit<Props, 'essence'> & {
  effects: readonly GearPlannerEffectSource[]
  sets: GearPlannerSetState
  onFind: (r: PathRequest | RegearRequest) => void
  initial?: PathRequest | RegearRequest
}) {
  const initialPath = initial?.kind === 'Regear' ? undefined : initial
  const [kind, setKind] = useState<PathRequest['kind'] | 'Regear'>(
    initial?.kind ?? (setup.character.focusStats?.length ? 'Focus stats' : 'Stat')
  )
  const [objective, setObjective] = useState(() => initialPathObjective(initialPath, data.enchantmentNames))
  const [bonusType, setBonusType] = useState(initialPath?.bonusType)
  const [locked, setLocked] = useState<string[]>(initialPath?.locked ?? [])
  const [protectedTiers, setProtectedTiers] = useState<string[]>(initialPath?.protectedTiers ?? [])
  const [character, setCharacter] = useState(initialPath?.character ?? '')
  const [augmentMode, setAugmentMode] = useState(initial?.augmentMode ?? 'all')
  const [excludeRaidGear, setExcludeRaidGear] = useState(initial?.excludeRaidGear ?? false)
  const { inventory } = useTroveInventory()
  const characters = useMemo(() => troveCharacterNames(inventory), [inventory])
  const projectedEffects = useMemo(() => effects.filter((source) => !isMythicCraftEffect(source)), [effects])
  const { stats, equipped } = useStatCatalog(data, owner, projectedEffects)
  const active = sets.sets.flatMap((s) =>
    s.thresholds.filter((t) => t.isActive).map((t) => setTierOption(s, t))
  )
  const next = sets.sets.flatMap((s) => {
    const tier = s.thresholds.find((t) => !t.isActive)
    return tier ? [setTierOption(s, tier)] : []
  })
  const focus = setup.character.focusStats ?? []
  const objectives: (typeof kind)[] = ['Stat', 'Set bonuses', 'Set tier', 'Regear']
  const valid =
    kind === 'Set bonuses' ||
    (kind === 'Focus stats'
      ? focus.length > 0
      : objective && (kind === 'Stat' ? stats.has(objective) : next.some((t) => t.value === objective)))
  return (
    <Stack p='md' gap='md'>
      <div>
        <Text fw={700}>{setup.name}</Text>
        <Text size='xs' c='dimmed'>
          {owner} · Equipment levels {setup.minimumLevel}–{setup.maximumLevel}
        </Text>
      </div>
      <SegmentedControl
        aria-label='Objective type'
        size='xs'
        styles={{ label: { whiteSpace: 'normal' } }}
        data={focus.length ? ['Focus stats', ...objectives] : objectives}
        value={kind}
        onChange={(v) => {
          setKind(v)
          setObjective(null)
          setBonusType(undefined)
        }}
      />
      <Checkbox
        label='Exclude raid gear'
        checked={excludeRaidGear}
        onChange={(event) => {
          setExcludeRaidGear(event.currentTarget.checked)
        }}
      />
      {kind === 'Regear' ? (
        <RegearOptions
          setup={setup}
          sets={sets}
          initial={initial?.kind === 'Regear' ? initial : undefined}
          augmentMode={augmentMode}
          onAugmentChange={setAugmentMode}
          onFind={(request) => {
            onFind({ ...request, excludeRaidGear })
          }}
        />
      ) : (
        <>
          {kind === 'Focus stats' ? (
            <Text size='sm'>{focus.join(' › ')}</Text>
          ) : kind === 'Stat' ? (
            <StatObjectivePicker
              verbatim={Boolean(data.enchantmentNames)}
              stats={stats}
              equipped={equipped}
              value={objective}
              bonus={bonusType}
              onSelect={(name, type) => {
                setObjective(name)
                setBonusType(type)
              }}
            />
          ) : kind === 'Set tier' && (
            <Select
              comboboxProps={{ withinPortal: false }}
              searchable
              label='Complete next set tier'
              placeholder='Choose a tier'
              data={next}
              value={objective}
              onChange={setObjective}
              nothingFoundMessage='No incomplete equipped set tiers'
            />
          )}
          <MultiSelect
            comboboxProps={{ withinPortal: false }}
            searchable
            label='Lock slots'
            placeholder='Any slot may change'
            data={[...ownerSlots[owner]]}
            value={locked}
            onChange={setLocked}
          />
          {active.length > 0 && (
            <MultiSelect
              comboboxProps={{ withinPortal: false }}
              label='Protect active tiers'
              placeholder='Choose tiers to retain'
              data={active}
              value={protectedTiers.filter((t) => active.some((option) => option.value === t))}
              onChange={setProtectedTiers}
            />
          )}
          <Autocomplete
            comboboxProps={{ withinPortal: false }}
            label='Trove character'
            placeholder='Any character'
            value={character}
            data={characters}
            onChange={setCharacter}
          />
          <UpgradeAugmentFilter value={augmentMode} onChange={setAugmentMode} />
          <Button
            leftSection={<IconRoute size={16} />}
            disabled={!valid}
            onClick={() => {
              if (valid)
                onFind({
                  tierLabels: Object.fromEntries([...active, ...next].map(t => [t.value, t.label])),
                  kind,
                  objective: kind === 'Focus stats' || kind === 'Set bonuses' ? kind : (objective ?? ''),
                  bonusType,
                  locked,
                  protectedTiers: protectedTiers.filter((t) => active.some((option) => option.value === t)),
                  character,
                  augmentMode,
                  excludeRaidGear
                })
            }}
          >
            Find paths
          </Button>
        </>
      )}
    </Stack>
  )
}

export function UpgradeResults({
  setup,
  owner,
  data,
  essence,
  request,
  onApply,
  onSave
}: Props & {
  request: PathRequest
  onApply: (path: UpgradePath) => void
  onSave: (setup: GearPlannerSetup) => void
}) {
  const { inventory, importedAt } = useTroveInventory()
  const hasInventory = inventory.size > 0 || Boolean(importedAt)
  const [checked, setChecked] = useState(0)
  const [completed, setCompleted] = useState<{ inventory: typeof inventory; paths: UpgradePath[] }>()
  const paths = completed?.inventory === inventory ? completed.paths : null
  const [owned, setOwned] = useState(false)
  const [limit, setLimit] = useState(12)
  const [preview, setPreview] = useState<GearPlannerSetup | null>(null)
  useEffect(() => {
    const iterator = searchUpgradePaths(setup, owner, data, essence, request, inventory, hasInventory)
    let timer = window.setTimeout(run, 0)
    let count = 0,
      lastUpdate = 0
    function run() {
      const end = performance.now() + 10
      do {
        const step = iterator.next()
        count++
        if (step.done) {
          setCompleted({ inventory, paths: step.value })
          return
        }
      } while (performance.now() < end)
      if (performance.now() - lastUpdate > 200) {
        setChecked(count)
        lastUpdate = performance.now()
      }
      timer = window.setTimeout(run, 0)
    }
    return () => {
      window.clearTimeout(timer)
    }
  }, [setup, owner, data, essence, request, inventory, hasInventory])
  const visible = paths?.filter((p) => !inventory.size || !owned || p.availability === 'Owned' || p.availability === 'Collect')
  const countLabel = visible?.length === 1 ? ' path' : ' paths'
  return (
    <Stack p='md' gap='sm'>
      <div>
        <Text size='xs' c='dimmed'>
          {owner} · {setup.name}
        </Text>
        <Text fw={700} size='lg'>
          {request.tierLabels?.[request.objective] ?? request.objective}
          {request.bonusType && ' · ' + bonusLabel(request.bonusType)}
        </Text>
        <Text size='sm' c='dimmed'>
          Single equipment changes
          {request.augmentMode === 'owned' && ' and compatible owned augments'}
          {(!request.augmentMode || request.augmentMode === 'all') && ' and compatible open sockets'}
          {request.excludeRaidGear && ' · Excluding new raid gear'}
          {request.locked.length ? ' · Locked: ' + request.locked.join(', ') : ''}
          {request.protectedTiers.length ? ' · Protected: ' + request.protectedTiers.map(id => request.tierLabels?.[id] ?? id).join(', ') : ''}
        </Text>
      </div>
      {!hasInventory && <Text size='sm' c='dimmed'>Import Trove to check ownership.</Text>}
      <Group justify='space-between'>
        <Text role='status' size='sm'>
          {visible ? String(visible.length) + countLabel : 'Checking loadout changes… ' + checked.toLocaleString()}
        </Text>
        {inventory.size > 0 && (
          <Checkbox
            label='Owned or collectible'
            checked={owned}
            onChange={(e) => {
              setOwned(e.currentTarget.checked)
            }}
          />
        )}
      </Group>
      {visible?.length === 0 && (
        <Text size='sm'>
          {owned
            ? 'No matching path is accounted for in Trove.'
            : 'No change meets this objective with the selected filters.'}
        </Text>
      )}
      {keyedEntries(visible?.slice(0, limit) ?? [], (path) => JSON.stringify([path.slot, path.name, path.change])).map(
        ({ value: path, key }) => {
          const copy = { ...path.setup, id: 'preview:' + setup.id, name: setup.name + ' · ' + path.name }
          return (
            <article className={css.path} key={key}>
              <div className={css.gain}>
                {path.delta}
                {path.totals && (
                  <Text size='xs' c='dimmed'>
                    {path.totals}
                  </Text>
                )}
              </div>
              <div className={css.details}>
                <Text fw={700}>{path.name}</Text>
                <Text size='sm'>
                  {path.slot} · {path.change}
                </Text>
                {path.focus.some((entry) => entry.delta) && <Text size='sm'>{focusSummary(path.focus)}</Text>}
                <SuggestedAugments augments={path.augments} />
                {request.kind === 'Set bonuses' && (
                  <Text size='sm'>{path.gainedTiers.join(' · ')}</Text>
                )}
                {path.bonusChanges.length > 0 && <Text size='xs'>{path.bonusChanges.join(' · ')}</Text>}
                <Group gap='xs'>
                  {path.availability && <Badge
                    variant='light'
                    color={path.availability === 'Owned' || path.availability === 'Collect' ? 'teal' : 'gray'}
                  >
                    {path.availability}
                  </Badge>}
                  <Text size='xs' c='dimmed'>
                    {path.location}
                  </Text>
                </Group>
                {path.losses.length > 0 && (
                  <Text component='div' size='xs' c='orange'>
                    Trade-offs · <ChangeSummary entries={path.losses} label='Trade-offs' />
                  </Text>
                )}
              </div>
              <Group gap='xs'>
                <Button
                  size='compact-sm'
                  onClick={() => {
                    onApply(path)
                  }}
                >
                  Apply to current setup
                </Button>
                <Button
                  size='compact-sm'
                  variant='light'
                  onClick={() => {
                    onSave(copy)
                  }}
                >
                  Save as setup
                </Button>
                <Button
                  size='compact-sm'
                  variant='subtle'
                  onClick={() => {
                    setPreview(copy)
                  }}
                >
                  Preview
                </Button>
              </Group>
            </article>
          )
        }
      )}
      {visible && visible.length > limit && (
        <Button
          variant='subtle'
          onClick={() => {
            setLimit(limit + 12)
          }}
        >
          Show more paths
        </Button>
      )}
      {preview && (
        <LoadoutComparison
          setups={[withoutMythicRolls(setup), withoutMythicRolls(preview)]}
          active={preview}
          initialOwner={owner}
          data={data}
          essence={essence}
          onClose={() => {
            setPreview(null)
          }}
        />
      )}
    </Stack>
  )
}
