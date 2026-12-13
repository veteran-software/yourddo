import { Button, Group, NumberInput, Select, Stack, Text } from '@mantine/core'
import { useEffect, useState } from 'react'
import type { EssenceCraftingData } from '../../essenceCrafting/essenceCrafting.types'
import type { GearOwner } from '../character'
import LoadoutComparison from '../components/LoadoutComparison'
import UpgradeAugmentFilter from '../components/UpgradeAugmentFilter'
import { focusSummary } from '../focusStats'
import type { GearPlannerData } from '../gearPlanner.types'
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
    const tier = set.thresholds.filter(({ isActive }) => isActive).at(-1)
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
  request
}: Readonly<{
  setup: GearPlannerSetup
  owner: GearOwner
  data: GearPlannerData
  essence: EssenceCraftingData
  request: RegearRequest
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
        {request.preserve && (
          <Text size='sm' c='dimmed'>
            Preserving {request.preserve.label}
          </Text>
        )}
      </div>
      {result === undefined ? (
        <Text role='status' size='sm'>
          Searching loadouts…
        </Text>
      ) : !result ? (
        <Text role='status' size='sm'>
          No loadout found at this level that keeps the selected set tier.
        </Text>
      ) : !result.changed.length ? (
        <Text role='status' size='sm'>
          No upgrade found within these settings.
        </Text>
      ) : (
        <>
          <Text role='status' size='sm'>
            {result.retained} of {result.tracked} current enchantments retained
          </Text>
          {focus && <Text size='sm'>{focus}</Text>}
          <ul>
            {result.changed.map((slot) => (
              <li key={slot}>
                {slot} ·{' '}
                {result.setup.equipment[slot] === setup.equipment[slot]
                  ? 'Augments changed'
                  : (result.setup.equipment[slot]?.source.name ?? 'Unequipped')}
              </li>
            ))}
          </ul>
          <Group>
            <Button
              onClick={() => {
                setPreviewOpen(true)
              }}
            >
              Preview loadout
            </Button>
          </Group>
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
