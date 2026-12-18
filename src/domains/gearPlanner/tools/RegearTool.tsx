import { Button, Group, NumberInput, Select, Stack, Text } from '@mantine/core'
import { useEffect, useState, type ReactNode } from 'react'
import type { EssenceCraftingData } from '../../essenceCrafting/essenceCrafting.types'
import type { GearOwner } from '../character'
import LoadoutComparison from '../components/LoadoutComparison'
import RegearLoadout from '../components/RegearLoadout'
import UpgradeAugmentFilter from '../components/UpgradeAugmentFilter'
import { focusSummary } from '../focusStats'
import type { GearPlannerData, GearPlannerItem, GearPlannerSlot } from '../gearPlanner.types'
import { withoutMythicRolls } from '../mythicCrafting'
import { searchRegear, type RegearRequest, type RegearResult } from '../regear'
import { setTierOption, type GearPlannerSetState } from '../sets'
import { gearPlannerMaximumLevel, gearPlannerMinimumLevel, type GearPlannerSetup } from '../setups'
import { useTroveInventory } from '../troveContext'
import type { UpgradeAugmentMode } from '../upgradeAugments'

export function RegearOptions({
  setup,
  sets,
  initial,
  augmentMode,
  onAugmentChange,
  onFind
}: Readonly<{
  setup: GearPlannerSetup
  sets: GearPlannerSetState
  initial?: RegearRequest
  augmentMode: UpgradeAugmentMode
  onAugmentChange: (mode: UpgradeAugmentMode) => void
  onFind: (request: RegearRequest) => void
}>) {
  const [level, setLevel] = useState<number | string>(initial?.level ?? setup.maximumLevel)
  const [selected, setSelected] = useState<string | null>(initial?.preserve?.id ?? null)
  const options = sets.sets.flatMap((set) => {
    const tier = set.thresholds.findLast(({ isActive }) => isActive)
    return tier ? [{ ...setTierOption(set, tier), name: set.name }] : []
  })
  const protectedTier = options.find(({ value }) => value === selected)
  const valid =
    typeof level === 'number' &&
    Number.isInteger(level) &&
    level >= gearPlannerMinimumLevel &&
    level <= gearPlannerMaximumLevel
  return (
    <>
      <NumberInput
        label='Target level'
        description='Maximum level for the proposed equipment and augments.'
        min={gearPlannerMinimumLevel}
        max={gearPlannerMaximumLevel}
        allowDecimal={false}
        value={level}
        onChange={setLevel}
      />
      <Select
        label='Preserve a set'
        placeholder={options.length ? 'Any set may change' : 'No active set tiers'}
        data={options}
        disabled={!options.length}
        value={protectedTier?.value ?? null}
        onChange={setSelected}
        clearable
        comboboxProps={{ withinPortal: false }}
      />
      <UpgradeAugmentFilter value={augmentMode} onChange={onAugmentChange} />
      <Button
        disabled={!valid}
        onClick={() => {
          if (!valid) return
          onFind({
            kind: 'Regear',
            level,
            augmentMode,
            preserve: protectedTier && { id: protectedTier.value, name: protectedTier.name, label: protectedTier.label }
          })
        }}
      >
        Find regear
      </Button>
    </>
  )
}

export function RegearResults({
  setup,
  owner,
  data,
  essence,
  request,
  slots,
  view,
  renderItemArt,
  onApply,
  onSave
}: Readonly<{
  setup: GearPlannerSetup
  owner: GearOwner
  data: GearPlannerData
  essence: EssenceCraftingData
  request: RegearRequest
  slots: readonly GearPlannerSlot[]
  view: 'list' | 'grid'
  renderItemArt: (item: GearPlannerItem) => ReactNode
  onApply: (result: RegearResult) => void
  onSave: (setup: GearPlannerSetup) => void
}>) {
  const { inventory } = useTroveInventory()
  const [complete, setComplete] = useState<{
    inventory: typeof inventory
    result: RegearResult | null
  }>()
  const [previewOpen, setPreviewOpen] = useState(false)
  useEffect(() => {
    const search = searchRegear(setup, owner, data, essence, request, inventory)
    let timer = window.setTimeout(function run() {
      const end = performance.now() + 10
      do {
        const step = search.next()
        if (step.done) {
          setComplete({ inventory, result: step.value })
          return
        }
      } while (performance.now() < end)
      timer = window.setTimeout(run, 0)
    }, 0)
    return () => {
      window.clearTimeout(timer)
    }
  }, [setup, owner, data, essence, request, inventory])

  const result = complete?.inventory === inventory ? complete.result : undefined
  const focus = result && focusSummary(result.focus)
  let status: string
  if (result === undefined) status = 'Searching loadouts…'
  else if (!result) status = 'No loadout found at this level that keeps the selected set tier.'
  else if (!result.changed.length) status = 'No upgrade found within these settings.'
  else status = `${String(result.retained)} of ${String(result.tracked)} current enchantments retained`
  const preview = previewOpen &&
    result && {
      ...withoutMythicRolls(result.setup),
      id: 'regear:' + setup.id,
      name: 'Level ' + String(request.level) + ' preview'
    }
  return (
    <Stack p='md' gap='sm'>
      <div>
        <Text size='xs' c='dimmed'>
          {owner} · {setup.name}
        </Text>
        <Text fw={700}>Regear through level {request.level}</Text>
        {request.excludeRaidGear && <Text size='sm' c='dimmed'>Excluding new raid gear</Text>}
        {request.preserve && (
          <Text size='sm' c='dimmed'>
            Preserving {request.preserve.label}
          </Text>
        )}
      </div>
      <Text role='status' size='sm'>
        {status}
      </Text>
      {result && result.changed.length > 0 && (
        <>
          {focus && <Text size='sm'>{focus}</Text>}
          <Group gap='xs'>
            <Button
              onClick={() => {
                onApply(result)
              }}
            >
              Apply to current setup
            </Button>
            <Button
              variant='light'
              onClick={() => {
                onSave({ ...result.setup, name: setup.name + ' · Level ' + String(request.level) })
              }}
            >
              Save as new setup
            </Button>
            <Button
              variant='subtle'
              onClick={() => {
                setPreviewOpen(true)
              }}
            >
              Preview loadout
            </Button>
          </Group>
          <RegearLoadout
            result={result}
            slots={slots}
            view={view}
            data={data}
            essence={essence}
            renderItemArt={renderItemArt}
          />
          {preview && (
            <LoadoutComparison
              setups={[withoutMythicRolls(setup), preview]}
              active={preview}
              initialOwner={owner}
              data={data}
              essence={essence}
              onClose={() => {
                setPreviewOpen(false)
              }}
            />
          )}
        </>
      )}
    </Stack>
  )
}
