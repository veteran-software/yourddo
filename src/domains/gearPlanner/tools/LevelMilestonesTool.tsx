import {
  Accordion,
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  NumberInput,
  Paper,
  Select,
  Stack,
  Text,
  Title
} from '@mantine/core'
import { useLocalStorage } from '@mantine/hooks'
import { IconArrowRight, IconFlag, IconPlus, IconX } from '@tabler/icons-react'
import { useMemo, useState } from 'react'
import type { EssenceCraftingData } from '../../essenceCrafting/essenceCrafting.types'
import { allGearPlannerSlots, type GearPlannerData } from '../gearPlanner.types'
import { enabledOwners } from '../character'
import { comparisonRows, loadoutSnapshot } from '../loadoutComparison'
import { gearPlannerMaximumLevel, gearPlannerMinimumLevel, type GearPlannerSetup } from '../setups'

interface Milestone {
  level: number
  setupId: string
}

const validLevel = (level: unknown): level is number =>
  typeof level === 'number' &&
  Number.isInteger(level) &&
  level >= gearPlannerMinimumLevel &&
  level <= gearPlannerMaximumLevel

function readMilestones(raw: string | undefined): Milestone[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]')
    if (!Array.isArray(value)) return []
    const parsed = new Map<number, Milestone>()
    for (const entry of value as unknown[]) {
      if (
        entry &&
        typeof entry === 'object' &&
        'level' in entry &&
        validLevel(entry.level) &&
        'setupId' in entry &&
        typeof entry.setupId === 'string'
      )
        parsed.set(entry.level, { level: entry.level, setupId: entry.setupId })
    }
    return [...parsed.values()].sort((a, b) => a.level - b.level)
  } catch {
    return []
  }
}

function equipmentChange(before: string, after: string) {
  if (before === '—') return after
  if (after === '—') return 'Unequip ' + before
  return before + ' → ' + after
}

export default function LevelMilestonesTool({
  setups,
  activeSetupId,
  data,
  essence,
  onOpenSetup
}: Readonly<{
  setups: readonly GearPlannerSetup[]
  activeSetupId: string
  data: GearPlannerData
  essence: EssenceCraftingData
  onOpenSetup: (id: string) => void
}>) {
  const [milestones, setMilestones] = useLocalStorage<Milestone[]>({
    key: 'yourddo:gear-planner:level-milestones:v1',
    defaultValue: [],
    deserialize: readMilestones
  })
  const [draftLevel, setDraftLevel] = useState<number | string>('')
  const [setupId, setSetupId] = useState<string | null>(null)
  const selectedId = setups.some((setup) => setup.id === setupId) ? setupId : activeSetupId
  const existing = milestones.some((entry) => entry.level === draftLevel)
  const steps = useMemo(() => {
    const byId = new Map(setups.map((setup) => [setup.id, setup]))
    return milestones.map((milestone) => {
      const setup = byId.get(milestone.setupId)
      const gear: ReturnType<typeof loadoutSnapshot>['Gear'] = new Map()
      if (setup) {
        for (const owner of enabledOwners(setup.character.classes)) {
          for (const [key, value] of loadoutSnapshot(setup, owner, data, essence).Gear) gear.set(key, value)
        }
      }
      return { ...milestone, setup, gear }
    })
  }, [milestones, setups, data, essence])

  return (
    <Stack gap='md' p='md'>
      <div>
        <Title order={3} size='h4'>
          Plan your gear by level
        </Title>
        <Text size='sm' c='dimmed' mt={4}>
          Link saved setups to see what to keep and what to prepare for each level.
        </Text>
      </div>
      <Paper p='sm' withBorder>
        <Stack gap='xs'>
          <Select
            label='Setup for this milestone'
            data={setups.map(({ id, name }) => ({ value: id, label: name }))}
            value={selectedId}
            onChange={setSetupId}
            searchable
          />
          <NumberInput
            label='Character level'
            min={gearPlannerMinimumLevel}
            max={gearPlannerMaximumLevel}
            allowDecimal={false}
            value={draftLevel}
            onChange={setDraftLevel}
            error={existing ? 'A milestone already uses this level.' : undefined}
          />
          <Button
            leftSection={<IconPlus size={16} />}
            disabled={!selectedId || !validLevel(draftLevel) || existing}
            onClick={() => {
              if (!validLevel(draftLevel) || !selectedId) return
              setMilestones((previous) =>
                previous.some((entry) => entry.level === draftLevel)
                  ? previous
                  : [...previous, { level: draftLevel, setupId: selectedId }].sort((a, b) => a.level - b.level)
              )
              setDraftLevel('')
            }}
          >
            Add milestone
          </Button>
        </Stack>
      </Paper>
      {!steps.length && (
        <Text size='sm' c='dimmed'>
          Add a milestone to start a progression.
        </Text>
      )}
      <Accordion multiple variant='contained'>
        {steps.map(({ level, setup, gear }, index) => {
          const previous = steps.slice(0, index).findLast((step) => step.setup)
          const changes = comparisonRows(previous?.gear ?? new Map(), gear)
          const swaps = changes.filter(({ label, changed }) => !label.includes(' · ') && changed)
          const kept = changes.filter(({ label, changed }) => !label.includes(' · ') && !changed)
          const customization = changes.filter(({ label, changed }) => label.includes(' · ') && changed)
          const overLevel = setup
            ? allGearPlannerSlots.flatMap((slot) => {
                const item = setup.equipment[slot]
                if (!item || !gear.has(slot)) return []
                const minimum = Math.max(
                  setup.essenceCrafting[item.id]?.minimumLevel ?? item.minimumLevel,
                  item.absoluteMinimumLevel ?? 0,
                  ...Object.values(setup.slottedAugments[item.id] ?? {}).map(augment => augment.minLevel)
                )
                return minimum > level
                  ? [item.source.name + ' (ML ' + String(minimum) + ')']
                  : []
              })
            : []
          return (
            <Accordion.Item key={level} value={String(level)}>
              <Accordion.Control icon={<IconFlag size={17} aria-hidden />}>
                <Stack component='span' gap={3}>
                  <Text component='span' fw={650} size='sm'>
                    Level {level} · {setup?.name ?? 'Setup unavailable'}
                  </Text>
                  {setup && (
                    <Group component='span' gap={5}>
                      <Badge size='xs' variant='light'>
                        {swaps.length} {previous ? 'slot changes' : 'items to prepare'}
                      </Badge>
                      {kept.length > 0 && (
                        <Badge size='xs' color='teal' variant='light'>
                          {kept.length} to keep
                        </Badge>
                      )}
                    </Group>
                  )}
                </Stack>
              </Accordion.Control>
              <Accordion.Panel>
                <Stack gap='sm'>
                  {overLevel.length > 0 && (
                    <Alert color='yellow' title='Above this milestone’s level'>
                      {overLevel.join(' · ')}
                    </Alert>
                  )}
                  {setup ? (
                    <>
                      {swaps.length > 0 && (
                        <Stack gap={5}>
                          <Text size='xs' fw={650}>
                            {previous ? 'Prepare these swaps' : 'Prepare this gear'}
                          </Text>
                          {swaps.map(({ label, before, after }) => (
                            <div key={label}>
                              <Text size='xs' c='dimmed'>
                                {label}
                              </Text>
                              <Text size='sm'>{equipmentChange(before, after)}</Text>
                            </div>
                          ))}
                        </Stack>
                      )}
                      {customization.length > 0 && (
                        <details>
                          <Text component='summary' size='xs'>
                            Augment and upgrade changes ({customization.length})
                          </Text>
                          {customization.map(({ label, before, after }) => (
                            <Text size='xs' key={label}>
                              {label} · {before} → {after}
                            </Text>
                          ))}
                        </details>
                      )}
                      {kept.length > 0 && (
                        <details>
                          <Text component='summary' size='xs'>
                            Gear to keep ({kept.length})
                          </Text>
                          {kept.map(({ label, after }) => (
                            <Text size='xs' key={label}>
                              {label} · {after}
                            </Text>
                          ))}
                        </details>
                      )}
                      {changes.length === 0 && (
                        <Text size='sm' c='dimmed'>
                          Equip gear in this setup to plan its changes.
                        </Text>
                      )}
                    </>
                  ) : (
                    <Text size='sm' c='dimmed'>
                      Restore the linked setup or remove this milestone.
                    </Text>
                  )}
                  <Group justify='space-between'>
                    {setup && (
                      <Button
                        size='compact-xs'
                        variant='light'
                        rightSection={<IconArrowRight size={13} />}
                        onClick={() => {
                          onOpenSetup(setup.id)
                        }}
                      >
                        Open setup
                      </Button>
                    )}
                    <ActionIcon
                      variant='subtle'
                      color='gray'
                      aria-label={'Remove level ' + String(level) + ' milestone'}
                      onClick={() => {
                        setMilestones((current) => current.filter((entry) => entry.level !== level))
                      }}
                    >
                      <IconX size={16} />
                    </ActionIcon>
                  </Group>
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>
          )
        })}
      </Accordion>
    </Stack>
  )
}
